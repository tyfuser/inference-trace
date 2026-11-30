const maxEventSize = 1_048_576;

export async function* sseMessages(body) {
  const decoder = new TextDecoder();
  let buffer = '';
  let data = [];
  let dataSize = 0;
  for await (const bytes of body) {
    buffer += decoder.decode(bytes, { stream: true });
    let newline;
    while ((newline = buffer.search(/[\r\n]/)) !== -1) {
      if (buffer[newline] === '\r' && newline === buffer.length - 1) break;
      const line = buffer.slice(0, newline);
      const width = buffer.slice(newline, newline + 2) === '\r\n' ? 2 : 1;
      buffer = buffer.slice(newline + width);
      if (line === '') {
        if (data.length) yield data.join('\n');
        data = [];
        dataSize = 0;
      } else if (line === 'data' || line.startsWith('data:')) {
        const field = line === 'data' ? '' : line.slice(5).replace(/^ /, '');
        dataSize += field.length + 1;
        if (dataSize > maxEventSize) throw new Error('event-too-large');
        data.push(field);
      }
    }
    if (buffer.length > maxEventSize) {
      throw new Error('event-too-large');
    }
  }
  // The SSE protocol dispatches only records terminated by an empty line.
  if (buffer === '\r' && data.length) yield data.join('\n');
}

function tokenCount(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export async function collectStream(response, clock, result, maxEvents = 8192) {
  if (!response.ok) throw new Error(`http-${response.status}`);
  if (response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() !== 'text/event-stream') {
    await response.body?.cancel();
    throw new Error('unexpected-content-type');
  }
  if (!response.body) throw new Error('missing-body');

  for await (const message of sseMessages(response.body)) {
    const received = clock();
    if (message === '[DONE]') {
      result.done = received;
      break;
    }
    let value;
    try {
      value = JSON.parse(message);
    } catch {
      throw new Error('invalid-json-event');
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('invalid-json-event');
    if (value.error) throw new Error('endpoint-stream-error');

    const choices = value.choices ?? [];
    if (!Array.isArray(choices) || choices.some((choice) => !choice || typeof choice !== 'object' || Array.isArray(choice))) {
      throw new Error('invalid-choice-event');
    }
    for (const choice of choices) {
      if (choice.index !== 0 && choice.index !== undefined) continue;
      const content = choice.delta?.content;
      if (typeof content === 'string' && content.length) {
        if (result.events.length >= maxEvents) throw new Error('capture-event-limit');
        result.events.push([received, Buffer.byteLength(content, 'utf8')]);
      }
      if (typeof choice.finish_reason === 'string' && choice.finish_reason.length) {
        result.finish = choice.finish_reason.slice(0, 32);
      }
    }

    if (value.usage) {
      result.inputTokens = tokenCount(value.usage.prompt_tokens);
      result.outputTokens = tokenCount(value.usage.completion_tokens);
    }
  }

  if (result.done === null) throw new Error('incomplete-stream');
  if (result.finish === null) throw new Error('missing-finish-reason');
  if (result.finish === 'content_filter') throw new Error('content-filtered');
  if (result.finish === 'tool_calls' || result.finish === 'function_call') throw new Error('tool-call-finish');
  if (!['length', 'stop'].includes(result.finish)) throw new Error('unsupported-finish-reason');
  if (!result.events.length) throw new Error('empty-content');
}
