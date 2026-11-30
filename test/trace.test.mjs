import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { longestGap, nearestRank, summarize, validateTrace } from '../web/trace.mjs';

const sample = JSON.parse(readFileSync(new URL('../web/data/m4.json', import.meta.url)));

test('Stored experiment matches all six cells and requested token budget', () => {
  const trace = validateTrace(sample);
  assert.deepEqual(trace.runs.map((run) => run.concurrency), [1, 4, 4, 1, 1, 4]);
  for (const run of trace.runs) {
    assert.equal(run.requests.length, 32);
    assert.ok(run.requests.every((request) => !request.error && request.outputTokens === 80));
  }
  const serial = summarize(trace.runs.filter((run) => run.concurrency === 1), trace.protocol);
  const parallel = summarize(trace.runs.filter((run) => run.concurrency === 4), trace.protocol);
  assert.deepEqual([serial.attempts, parallel.attempts, serial.hits, parallel.hits], [96, 96, 96, 20]);
  assert.deepEqual([serial.first95, parallel.first95, serial.throughput, parallel.throughput].map(Math.round), [114, 276, 139, 331]);
});

test('Invalid dates and timestamp order are rejected rather than drawn', () => {
  const trace = structuredClone(sample);
  trace.runs[0].requests[0].events[0][0] = -1;
  assert.throws(() => validateTrace(trace), /invalid event timestamp/);
  trace.capturedAt = 'unknown';
  assert.throws(() => validateTrace(trace), /date/);
});

test('Failed requests remain in the SLO denominator and missing usage omits throughput', () => {
  const { runs, protocol } = structuredClone(sample);
  const [failed, complete] = runs[0].requests;
  runs[0].requests = [failed, complete];
  failed.error = 'timeout';
  complete.outputTokens = null;
  const stats = summarize([runs[0]], protocol);
  assert.equal(stats.attempts, 2);
  assert.equal(stats.hits, 1);
  assert.equal(stats.failures, 1);
  assert.equal(stats.throughput, null);
});

test('Rank and gap calculations handle empty and singleton groups', () => {
  assert.equal(nearestRank([], 0.95), null);
  assert.equal(nearestRank([9], 0.95), 9);
  assert.equal(nearestRank([10, 1, 2, 3], 0.5), 2);
  assert.equal(longestGap({ events: [[10, 5]] }), null);
  assert.deepEqual(longestGap({ events: [[10, 5], [18, 2], [45, 4], [48, 3]] }), {
    from: 18, to: 45, ms: 27, index: 2,
  });
});

test('Declared concurrency and the completion boundary are checked on import', () => {
  const trace = structuredClone(sample);
  const [first, second] = trace.runs[0].requests;
  const shift = second.start - first.start;
  second.start -= shift;
  second.end -= shift;
  second.headers -= shift;
  second.done -= shift;
  second.events = second.events.map(([time, size]) => [time - shift, size]);
  assert.throws(() => validateTrace(trace), /exceeds its declared concurrency/);
  const missingHeaders = structuredClone(sample);
  missingHeaders.runs[0].requests[0].headers = null;
  assert.throws(() => validateTrace(missingHeaders), /no completed content stream/);
});
