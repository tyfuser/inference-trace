import { readFile } from 'node:fs/promises';
import { validateTrace, summarize } from '../web/trace.mjs';

const argumentsGiven = process.argv.slice(2);
const path = argumentsGiven.find((argument) => argument !== '--table') ?? 'web/data/m4.json';
const trace = validateTrace(JSON.parse(await readFile(path, 'utf8')));
const conditions = new Map();

for (const run of trace.runs) {
  if (!conditions.has(run.concurrency)) conditions.set(run.concurrency, []);
  conditions.get(run.concurrency).push(run);
}

const comparison = [...conditions].sort(([left], [right]) => left - right).map(([concurrency, runs]) => ({
  concurrency,
  blocks: runs.map((run) => ({ block: run.block, ...summarize([run], trace.protocol) })),
  total: summarize(runs, trace.protocol),
}));

if (argumentsGiven.includes('--table')) {
  console.log('Concurrency   First content p95   Met both targets');
  for (const { concurrency, total } of comparison) {
    const first = total.first95 === null ? '—' : `${Math.round(total.first95)} ms`;
    console.log(`${String(concurrency).padStart(7)}${first.padStart(21)}${`${total.hits}/${total.attempts}`.padStart(21)}`);
  }
} else {
  console.log(JSON.stringify({ model: trace.model, protocol: trace.protocol, conditions: comparison }, null, 2));
}
