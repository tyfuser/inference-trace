const maxTraceBytes = 32 * 1024 * 1024;
const maxTraceEvents = 500_000;
const maxRequestEvents = 8192;
export { maxTraceBytes, maxTraceEvents, maxRequestEvents };

const number = (value, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  Number.isFinite(value) && value >= min && value <= max;
const integer = (value, min, max) => Number.isSafeInteger(value) && number(value, min, max);
const string = (value, max = 100) => typeof value === 'string' && value.length > 0 && value.length <= max;
const nullableText = (text, max) => text === null || string(text, max);
const nullableCount = (value) => value === null || integer(value, 0, 2_000_000);

export function validateTrace(trace) {
  if (!trace || trace.schema !== 'inference-trace/1') throw new Error('Expected an Inference Trace version 1 capture.');
  if (!string(trace.label) || !string(trace.capturedAt, 35) || Number.isNaN(Date.parse(trace.capturedAt))) {
    throw new Error('The capture is missing its name or date.');
  }
  if (!trace.model || !['name', 'runtime', 'hardware', 'os', 'node'].every((key) => string(trace.model[key]))) {
    throw new Error('The capture is missing model, runtime or hardware details.');
  }
  const protocol = trace.protocol;
  if (!protocol || !string(protocol.workload) || protocol.schedule !== 'closed-loop'
    || !integer(protocol.maxTokens, 1, 1024) || !integer(protocol.firstSloMs, 1, 120000)
    || !integer(protocol.finishSloMs, protocol.firstSloMs, 120000)) {
    throw new Error('The capture is missing a supported workload or response targets.');
  }
  if (!Array.isArray(trace.runs) || !trace.runs.length || trace.runs.length > 60) {
    throw new Error('The capture must have between 1 and 60 runs.');
  }

  const ids = new Set();
  const cells = new Set();
  let eventCount = 0;
  for (const run of trace.runs) {
    if (!run || !string(run.id, 32) || ids.has(run.id) || !integer(run.block, 1, 10)
      || !integer(run.concurrency, 1, 32) || cells.has(`${run.block}:${run.concurrency}`)
      || !Array.isArray(run.requests) || !run.requests.length || run.requests.length > 256) {
      throw new Error('A run has an invalid identifier, block, concurrency or request count.');
    }
    ids.add(run.id);
    cells.add(`${run.block}:${run.concurrency}`);
    const keys = new Set();
    for (const request of run.requests) {
      if (!request || !integer(request.id, 1, 256) || keys.has(request.id) || !string(request.group, 40)
        || !number(request.start) || !number(request.end, request.start)
        || (request.headers !== null && !number(request.headers, request.start, request.end))
        || (request.done !== null && !number(request.done, request.headers ?? request.start, request.end))
        || !nullableText(request.error, 80) || !nullableText(request.finish, 32)
        || !nullableCount(request.inputTokens) || !nullableCount(request.outputTokens)
        || !Array.isArray(request.events) || request.events.length > maxRequestEvents) {
        throw new Error(`Run ${run.id} has a malformed request.`);
      }
      keys.add(request.id);
      eventCount += request.events.length;
      if (eventCount > maxTraceEvents) throw new Error('This capture contains too many events to open in the browser.');
      let before = request.headers ?? request.start;
      for (const event of request.events) {
        if (!Array.isArray(event) || event.length !== 2
          || !number(event[0], before, request.done ?? request.end) || !integer(event[1], 1, maxTraceBytes)) {
          throw new Error(`Run ${run.id}, request ${request.id} has an invalid event timestamp or byte count.`);
        }
        before = event[0];
      }
      if (!request.error && (request.headers === null || request.done === null
        || !['length', 'stop'].includes(request.finish) || !request.events.length)) {
        throw new Error(`Run ${run.id}, request ${request.id} has no completed content stream.`);
      }
    }
    const boundaries = run.requests.filter(({ start, end }) => start < end)
      .flatMap(({ start, end }) => [[start, 1], [end, -1]])
      .sort(([leftTime, leftChange], [rightTime, rightChange]) => leftTime - rightTime || leftChange - rightChange);
    let active = 0;
    for (const [, change] of boundaries) {
      active += change;
      if (active > run.concurrency) throw new Error(`Run ${run.id} exceeds its declared concurrency.`);
    }
  }
  return trace;
}

export function firstContent(request) {
  return request.events.length ? request.events[0][0] - request.start : null;
}

export function completion(request) {
  return request.done === null ? null : request.done - request.start;
}

export function longestGap(request) {
  let best = null;
  for (let index = 1; index < request.events.length; index++) {
    const from = request.events[index - 1][0];
    const to = request.events[index][0];
    if (!best || to - from > best.ms) best = { from, to, ms: to - from, index };
  }
  return best;
}

export function nearestRank(values, quantile) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * quantile) - 1)];
}

export function summarize(runs, protocol) {
  const attempts = runs.flatMap((run) => run.requests);
  const success = attempts.filter((row) => !row.error);
  const timeMs = runs.reduce((sum, run) => {
    const starts = run.requests.map((row) => row.start);
    const ends = run.requests.map((row) => row.end);
    return sum + Math.max(...ends) - Math.min(...starts);
  }, 0);
  const usageAvailable = success.length > 0 && success.every((row) => row.outputTokens !== null);
  const tokens = usageAvailable ? success.reduce((sum, row) => sum + row.outputTokens, 0) : null;
  const hits = success.filter((row) =>
    firstContent(row) <= protocol.firstSloMs && completion(row) <= protocol.finishSloMs).length;
  return {
    attempts: attempts.length,
    failures: attempts.length - success.length,
    first50: nearestRank(success.map(firstContent), 0.5),
    first95: nearestRank(success.map(firstContent), 0.95),
    completion95: nearestRank(success.map(completion), 0.95),
    throughput: tokens !== null && timeMs > 0 ? tokens * 1000 / timeMs : null,
    hits,
    goodput: timeMs > 0 ? hits * 1000 / timeMs : null,
  };
}

export function eventLog(request) {
  const log = [{ name: 'Request sent', time: request.start, detail: '' }];
  if (request.headers !== null) log.push({ name: 'Response headers', time: request.headers, detail: '' });
  request.events.forEach(([time, bytes], index) => log.push({
    name: index === 0 ? 'First content' : `Content ${index + 1}`, time,
    detail: `${bytes} B`, sequence: index,
  }));
  if (request.done !== null) log.push({ name: 'Stream done', time: request.done, detail: request.finish ?? '' });
  if (request.error) log.push({ name: 'Request failed', time: request.end, detail: request.error });
  return log;
}
