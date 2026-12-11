export interface EventTapLimits {
  // the characters of one event, its unended line included
  readonly eventLength: number;
  readonly responseBytes: number;
}

const lineEndPattern = /\r\n|\r|\n/u;

// Passes every byte of a server-sent event stream on unchanged, and hands the parsed data of each
// event to `collect` as the event ends. Data that is not JSON is null. Past a limit it calls
// `onLimit` and errors the stream, which cancels the response body.
export function buildEventTap(
  collect: (data: unknown) => void,
  limits: EventTapLimits,
  onLimit: () => void,
): TransformStream<Uint8Array, Uint8Array> {
  const decoder = new TextDecoder();

  const reader = makeLineReader(collect);
  let pending = '';
  let isAfterCR = false;
  let responseBytes = 0;

  return new TransformStream({
    transform: (chunk, controller) => {
      responseBytes += chunk.byteLength;

      const decoded = decoder.decode(chunk, { stream: true });

      // The event stream standard ends a line with CR, LF or CRLF. A CR at the end of a chunk ends
      // its line at once, because the package can stop reading on that event, so an LF that starts
      // the next chunk belongs to the same line end.
      const text = isAfterCR && decoded.startsWith('\n') ? decoded.slice(1) : decoded;

      if (decoded !== '') {
        isAfterCR = decoded.endsWith('\r');
      }

      const lines = (pending + text).split(lineEndPattern);

      pending = lines.pop() ?? '';

      let longestEvent = 0;

      for (const line of lines) {
        longestEvent = Math.max(longestEvent, reader.eventLength() + line.length);

        reader.takeLine(line);
      }

      const isPastLimit =
        responseBytes > limits.responseBytes ||
        Math.max(longestEvent, reader.eventLength() + pending.length) > limits.eventLength;

      if (isPastLimit) {
        onLimit();

        controller.error(new Error('the model API sent a response past the guest limit'));

        return;
      }

      controller.enqueue(chunk);
    },

    // The package's own decoders end the last event when the stream ends, blank line or not.
    flush: () => {
      if (pending !== '') {
        reader.takeLine(pending);
      }

      reader.takeLine('');
    },
  });
}

interface LineReader {
  readonly takeLine: (line: string) => void;
  readonly eventLength: () => number;
}

// A blank line ends an event, and an event with no data field gives nothing.
function makeLineReader(collect: (data: unknown) => void): LineReader {
  let dataLines: string[] = [];
  let length = 0;

  return {
    takeLine: (line) => {
      if (line === '') {
        if (dataLines.length > 0) {
          collect(parseEventData(dataLines.join('\n')));
        }

        dataLines = [];
        length = 0;

        return;
      }

      if (line === 'data') {
        dataLines.push('');
      } else if (line.startsWith('data:')) {
        const data = line.slice('data:'.length).replace(/^ /u, '');

        dataLines.push(data);

        length += data.length;
      }
    },
    eventLength: () => length,
  };
}

function parseEventData(data: string): unknown {
  try {
    return JSON.parse(data);
  } catch {
    return null;
  }
}
