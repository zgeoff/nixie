import { isRecord } from './is-record.ts';
import { parseJSONOrNull } from './parse-json-or-null.ts';
import { readUsage } from './read-usage.ts';
import type { Fields, ReadUsage, StreamEnd } from './types.ts';

// The stream ends for its reader only after the count is written, so a caller that read a whole
// reply never races its own next request past the count. A reader that stops early, or an upstream
// that breaks, still counts what the events reported.
export function buildCountedStream(
  body: ReadableStream<Uint8Array>,
  onEnd: (read: ReadUsage, end: StreamEnd, absent: boolean, errored: boolean) => void,
  onProgress: (read: ReadUsage, absent: boolean) => void = () => {},
): ReadableStream<Uint8Array> {
  const reader = body.getReader();

  const decoder = new TextDecoder();

  let pending = '';
  let dataLines: string[] = [];
  let reported: Fields = {};
  let usage: ReadUsage | undefined;
  let ended = false;
  let started = false;
  let errored = false;

  const seen = new Set<string>();

  // an event of the stream holds one or more data lines, joined with a newline, and ends at a blank
  // line
  const dispatchEvent = () => {
    if (dataLines.length === 0) {
      return;
    }

    const text = dataLines.join('\n');

    dataLines = [];

    const event = parseJSONOrNull(text);

    if (!isRecord(event)) {
      started ||= text.trim() !== '[DONE]';

      return;
    }

    reported = foldEvent(reported, event, seen);
    usage = readUsage(reported, seen, usage);
    errored ||= event['type'] === 'error';
    started ||= event['type'] !== 'error' && event['type'] !== 'ping';
  };

  const readEvents = (text: string) => {
    pending += text;

    // a CR at the end of a chunk waits for the next chunk, which may start with its LF
    const held = pending.endsWith('\r') ? '\r' : '';
    const lines = pending.slice(0, pending.length - held.length).split(/\r\n|\r|\n/u);

    pending = (lines.pop() ?? '') + held;

    for (const line of lines) {
      if (line === '') {
        dispatchEvent();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice('data:'.length).replace(/^ /u, ''));
      }
    }

    onProgress(usage ?? readUsage({}), !started && errored);
  };

  const finish = (end: StreamEnd) => {
    if (ended) {
      return;
    }

    ended = true;

    readEvents(`${decoder.decode()}\n`);
    dispatchEvent();
    onEnd(usage ?? readUsage({}), end, !started && errored, errored);
  };

  return new ReadableStream<Uint8Array>({
    pull: async (controller) => {
      const chunk = await reader
        .read()
        .then((result) => ({ kind: 'read', result }) as const)
        .catch((error: unknown) => ({ kind: 'failed', error }) as const);

      if (chunk.kind === 'failed') {
        finish('failed');

        controller.error(chunk.error);

        return;
      }

      if (chunk.result.done) {
        finish('complete');

        controller.close();

        return;
      }

      readEvents(decoder.decode(chunk.result.value, { stream: true }));

      controller.enqueue(chunk.result.value);
    },
    cancel: async (reason) => {
      finish('cancelled');

      await reader.cancel(reason);
    },
  });
}

function foldEvent(held: Fields, event: Fields, seen: Set<string>): Fields {
  const message = event['message'];
  const delta = event['type'] === 'message_delta';
  const start = event['type'] === 'message_start';

  if (start) {
    seen.add('start');
  }

  if (event['type'] === 'message_stop') {
    seen.add('stop');
  }

  const later = delta ? event['usage'] : null;
  const usage = start && isRecord(message) ? message['usage'] : later;

  if (!isRecord(usage)) {
    return held;
  }

  const totals = [
    'input_tokens',
    'output_tokens',
    'cache_read_input_tokens',
    'cache_creation_input_tokens',
  ];

  if (totals.some((key) => hasDecreased(held[key], usage[key]))) {
    seen.add('decreasing-usage');
  }

  if (delta && typeof usage['output_tokens'] === 'number') {
    seen.add('final');
  }

  const previous = held['cache_creation'];
  const cache = usage['cache_creation'];
  const merged = { ...held, ...buildUpdates(usage) };

  if (isRecord(previous) && isRecord(cache)) {
    const lifetimes = ['ephemeral_5m_input_tokens', 'ephemeral_1h_input_tokens'];

    if (lifetimes.some((key) => cache[key] !== 0 && hasDecreased(previous[key], cache[key]))) {
      seen.add('decreasing-usage');
    }

    merged['cache_creation'] = { ...previous, ...buildUpdates(cache) };
  }

  return merged;
}

function hasDecreased(previous: unknown, current: unknown): boolean {
  return typeof previous === 'number' && typeof current === 'number' && current < previous;
}

function buildUpdates(fields: Fields): Fields {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== null));
}
