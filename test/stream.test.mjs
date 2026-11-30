import test from 'node:test';
import assert from 'node:assert/strict';
import { sseMessages, collectStream } from '../scripts/stream.mjs';

const encoder = new TextEncoder();
const encode = (value) => `data: ${JSON.stringify(value)}\r\n\r\n`;
const choice = (delta, finish_reason = null) => ({ choices: [{ index: 0, delta, finish_reason }] });

function response(message, width = 7, status = 200) {
  const bytes = encoder.encode(message);
  let offset = 0;
  return new Response(new ReadableStream({
    pull(controller) {
      if (offset >= bytes.length) controller.close();
      else controller.enqueue(bytes.slice(offset, offset += width));
    },
  }), { status, headers: { 'content-type': 'text/event-stream' } });
}
const record = () => ({ events: [], done: null, finish: null, inputTokens: null, outputTokens: null });

test('SSE reads CRLF, CR, comments, multiline data and arbitrarily split UTF-8', async () => {
  const feed = response(': pulse\r\ndata: 好\r\ndata: second\r\n\r\ndata: third\r\r', 1);
  assert.deepEqual(await Array.fromAsync(sseMessages(feed.body)), ['好\nsecond', 'third']);
});

test('Only visible content contributes receipt events and server usage is separate', async () => {
  const feed = response([
    encode(choice({ role: 'assistant' })),
    encode(choice({ reasoning_content: 'thinking' })),
    encode(choice({ content: '' })),
    encode(choice({ content: '你好 World' })),
    encode(choice({ content: '!' })),
    encode(choice({}, 'length')),
    encode({ choices: [], usage: { prompt_tokens: 82, completion_tokens: 7 } }),
    'data: [DONE]\r\n\r\n',
  ].join(''), 9);
  let tick = 0;
  const result = record();
  await collectStream(feed, () => ++tick, result);
  assert.deepEqual(result, { events: [[4, 12], [5, 1]], finish: 'length', done: 8, inputTokens: 82, outputTokens: 7 });
});

test('Truncated and content-free streams fail with distinct codes', async () => {
  await assert.rejects(
    collectStream(response(encode(choice({ content: 'Partial' }, 'stop')) + 'data: [DONE]\n'), () => 20, record()),
    /incomplete-stream/,
  );
  await assert.rejects(
    collectStream(response(encode(choice({ role: 'assistant' }, 'stop')) + 'data: [DONE]\n\n'), () => 20, record()),
    /empty-content/,
  );
  await assert.rejects(collectStream(response('data: {}\n\n', 7, 429), () => 20, record()), /http-429/);
});

test('Malformed data and server errors stay distinct from connection failures', async () => {
  await assert.rejects(collectStream(response('data: [\n\n'), () => 20, record()), /invalid-json-event/);
  await assert.rejects(collectStream(response(encode({ error: { message: 'private' } })), () => 20, record()), /endpoint-stream-error/);
});

test('A filtered, tool-call or unsupported finish cannot count as a completed text response', async () => {
  for (const [reason, code] of [['content_filter', 'content-filtered'], ['tool_calls', 'tool-call-finish'], ['odd', 'unsupported-finish-reason']]) {
    await assert.rejects(collectStream(response(encode(choice({ content: 'Partial' }, reason)) + 'data: [DONE]\n\n'), () => 30, record()), new RegExp(code));
  }
});

test('Reject impostor media types, malformed choices and complete oversized events', async () => {
  const impostor = new Response('data: [DONE]\n\n', { headers: { 'Content-Type': 'application/octet-stream; x=text/event-stream' } });
  await assert.rejects(collectStream(impostor, () => 20, record()), /unexpected-content-type/);
  await assert.rejects(collectStream(response(encode({ choices: [null] })), () => 20, record()), /invalid-choice-event/);
  const oversized = response('data: ' + 'x'.repeat(1_048_576) + '\n\n', 2_000_000);
  await assert.rejects(Array.fromAsync(sseMessages(oversized.body)), /event-too-large/);
});
