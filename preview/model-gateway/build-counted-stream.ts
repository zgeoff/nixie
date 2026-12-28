import { isRecord } from './is-record.ts';
import { parseJSONOrNull } from './parse-json-or-null.ts';
import type { ReadUsage } from './read-usage.ts';
import { readUsage } from './read-usage.ts';

// The stream ends for its reader only after the count is written, so a caller that read a whole
// reply never races its own next request past the count. A reader that stops early, or an upstream
// that breaks, still counts what the events reported.
export function buildCountedStream(
  body: ReadableStream<Uint8Array>,
  onEnd: (read: ReadUsage, complete: boolean, absent: boolean) => void,
  onProgress: (read: ReadUsage, absent: boolean) => void = () => {},
): ReadableStream<Uint8Array> {
  const reader = body.getReader();

  const decoder = new TextDecoder();

  let pending = '';
  let dataLines: string[] = [];
  let reported: Record<string, unknown> = {};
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

    onProgress(readUsage(reported, seen), !started && errored);
  };

  const finish = (complete: boolean) => {
    if (ended) {
      return;
    }

    ended = true;

    readEvents(`${decoder.decode()}\n`);
    dispatchEvent();
    onEnd(readUsage(reported, seen), complete, !started && (complete || errored));
  };

  return new ReadableStream<Uint8Array>({
    pull: async (controller) => {
      const chunk = await reader
        .read()
        .then((result) => ({ kind: 'read', result }) as const)
        .catch((error: unknown) => ({ kind: 'failed', error }) as const);

      if (chunk.kind === 'failed') {
        finish(false);

        controller.error(chunk.error);

        return;
      }

      if (chunk.result.done) {
        finish(true);

        controller.close();

        return;
      }

      readEvents(decoder.decode(chunk.result.value, { stream: true }));

      controller.enqueue(chunk.result.value);
    },
    cancel: async (reason) => {
      finish(false);

      await reader.cancel(reason);
    },
  });
}

type Fields = Readonly<Record<string, unknown>>;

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

  if (delta && typeof usage['output_tokens'] === 'number') {
    seen.add('final');
  }

  return {
    ...held,
    ...Object.fromEntries(Object.entries(usage).filter(([, value]) => value !== null)),
  };
}
