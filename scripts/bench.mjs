import { parseArgs } from 'node:util';
import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { arch, platform, release } from 'node:os';
import { workloadId, requestPrompt } from '../examples/workload.mjs';
import { collectStream } from './stream.mjs';
import { maxRequestEvents, maxTraceBytes, maxTraceEvents, validateTrace } from '../web/trace.mjs';

const { values } = parseArgs({
  options: {
    endpoint: { type: 'string', default: 'http://127.0.0.1:8080/v1/chat/completions' },
    model: { type: 'string', default: 'Qwen2.5-0.5B-Instruct' },
    label: { type: 'string', default: 'Local OpenAI-compatible endpoint' },
    runtime: { type: 'string', default: 'Unspecified' },
    revision: { type: 'string', default: '' },
    hardware: { type: 'string', default: `${platform()} ${arch()}` },
    concurrency: { type: 'string', default: '1,4' },
    requests: { type: 'string', default: '32' },
    blocks: { type: 'string', default: '3' },
    tokens: { type: 'string', default: '80' },
    timeout: { type: 'string', default: '30000' },
    first: { type: 'string', default: '250' },
    finish: { type: 'string', default: '3000' },
    output: { type: 'string', default: 'captures/trace.json' },
    'llama-cpp': { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h' },
  },
});

if (values.help) {
  console.log('npm run bench -- --endpoint URL --model MODEL --concurrency 1,4 --requests 32 --blocks 3 --output captures/trace.json');
  console.log('Optional: --label, --runtime, --revision, --hardware, --tokens, --timeout, --first, --finish, --llama-cpp');
  console.log('Provide an optional bearer token in INFERENCE_TRACE_API_KEY. URLs, keys, prompts and output text are omitted from captures.');
  process.exit(0);
}

function integer(value, option, min, max) {
  if (!/^\d+$/.test(value)) throw new Error(`--${option} must be an integer between ${min} and ${max}.`);
  const number = Number(value);
  if (number < min || number > max) throw new Error(`--${option} must be between ${min} and ${max}.`);
  return number;
}

const endpoint = new URL(values.endpoint);
if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password) {
  throw new Error('Use an HTTP(S) endpoint without embedded credentials.');
}

const concurrencies = [...new Set(values.concurrency.split(',').map((value) => integer(value, 'concurrency', 1, 32)))];
const requests = integer(values.requests, 'requests', Math.max(...concurrencies), 256);
const blocks = integer(values.blocks, 'blocks', 1, 10);
const maxTokens = integer(values.tokens, 'tokens', 1, 1024);
const budgetPerAttempt = Math.min(maxRequestEvents, Math.floor(maxTraceEvents / (concurrencies.length * requests * blocks)));
const timeoutMs = integer(values.timeout, 'timeout', 100, 120000);
const firstSloMs = integer(values.first, 'first', 1, 120000);
const finishSloMs = integer(values.finish, 'finish', firstSloMs, 120000);
if (concurrencies.length > 6 || maxTokens > budgetPerAttempt) {
  throw new Error('Reduce the number of conditions or the total attempted tokens.');
}

const headers = { 'Content-Type': 'application/json', Accept: 'text/event-stream' };
if (process.env.INFERENCE_TRACE_API_KEY) headers.Authorization = `Bearer ${process.env.INFERENCE_TRACE_API_KEY}`;

const allowedErrors = new Set([
  'event-too-large', 'unexpected-content-type', 'missing-body', 'invalid-json-event',
  'endpoint-stream-error', 'incomplete-stream', 'missing-finish-reason', 'empty-content',
  'invalid-choice-event', 'capture-event-limit', 'content-filtered', 'tool-call-finish', 'unsupported-finish-reason',
]);

async function send(index, start) {
  const clock = () => Math.round((performance.now() - start) * 1000) / 1000;
  const prompt = requestPrompt(index);
  const result = {
    id: index + 1,
    group: prompt.group,
    start: clock(),
    headers: null,
    events: [],
    done: null,
    end: null,
    inputTokens: null,
    outputTokens: null,
    finish: null,
    error: null,
  };
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      signal,
      redirect: 'error',
      body: JSON.stringify({
        model: values.model,
        messages: [{ role: 'user', content: prompt.text }],
        stream: true,
        stream_options: { include_usage: true },
        max_tokens: maxTokens,
        temperature: 0,
        ...(values['llama-cpp'] ? { cache_prompt: false, ignore_eos: true, seed: 42 } : {}),
      }),
    });
    result.headers = clock();
    if (!response.ok) await response.body?.cancel();
    await collectStream(response, clock, result, budgetPerAttempt);
  } catch (error) {
    result.error = signal.aborted ? 'timeout' : allowedErrors.has(error.message) || /^http-\d{3}$/.test(error.message)
      ? error.message : 'transport-error';
  }
  result.end = clock();
  return result;
}

async function run(block, concurrency) {
  const records = new Array(requests);
  let index = 0;
  const start = performance.now();
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (index < requests) {
      const current = index++;
      records[current] = await send(current, start);
    }
  }));
  const count = records.filter((record) => !record.error).length;
  console.log(`Block ${block} · concurrency ${concurrency} · ${count}/${requests} complete`);
  return { id: `b${block}-c${concurrency}`, block, concurrency, requests: records };
}

const trace = {
  schema: 'inference-trace/1',
  label: values.label.slice(0, 90),
  capturedAt: new Date().toISOString(),
  model: {
    name: values.model.slice(0, 90), revision: values.revision.slice(0, 160),
    runtime: values.runtime.slice(0, 90), hardware: values.hardware.slice(0, 90),
    os: `${platform()} ${release()} ${arch()}`, node: process.version,
  },
  protocol: {
    workload: workloadId, schedule: 'closed-loop', maxTokens, temperature: 0,
    timeoutMs, firstSloMs, finishSloMs, promptCache: values['llama-cpp'] ? 'disabled-requested' : 'server-default',
    ignoreEos: !!values['llama-cpp'], warmup: 2,
  },
  runs: [],
};

for (let index = 0; index < trace.protocol.warmup; index++) {
  const warmup = await send(index, performance.now());
  if (warmup.error) throw new Error(`Warm-up failed (${warmup.error}). Check endpoint, model and credential.`);
}
for (let block = 1; block <= blocks; block++) {
  const rotation = (block - 1) % concurrencies.length;
  const order = [...concurrencies.slice(rotation), ...concurrencies.slice(0, rotation)];
  for (const concurrency of order) trace.runs.push(await run(block, concurrency));
}

validateTrace(trace);
const serialized = JSON.stringify(trace) + '\n';
if (Buffer.byteLength(serialized) > maxTraceBytes) throw new Error('Capture exceeds 32 MiB. Reduce the workload size.');
await mkdir(dirname(values.output), { recursive: true });
const temporary = `${values.output}.${randomUUID()}.partial`;
try {
  await writeFile(temporary, serialized, { flag: 'wx' });
  await rename(temporary, values.output);
} finally {
  await rm(temporary, { force: true });
}
console.log(`Wrote ${values.output}`);
if (trace.runs.some((entry) => entry.requests.some((request) => request.error))) process.exitCode = 2;
