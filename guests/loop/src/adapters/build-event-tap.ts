export interface EventTapLimits {
  // the characters of one event: every line of it, each line end included
  readonly eventLength: number;
  readonly responseBytes: number;
}

const lineEndPattern = /\r\n|\r|\n/gu;

// Passes every byte of a server-sent event stream on unchanged, and hands the parsed data of each
// event to `collect` as the event ends. Data that is not JSON is null. Past a limit it calls
// `onLimit` and errors the stream, which cancels the response body.
export function buildEventTap(
  collect: (data: unknown) => void,
  limits: EventTapLimits,
  onLimit: () => void,
): TransformStream<Uint8Array, Uint8Array> {
  const decoder = new TextDecoder();

  const takeLine = makeLineReader(collect);

  // the pieces of the line that has no end yet, joined once as it ends, so each chunk is scanned
  // once however long the line grows
  let pieces: string[] = [];
  let eventLength = 0;
  let isAfterCR = false;
  let responseBytes = 0;

  const stop = (controller: TransformStreamDefaultController<Uint8Array>): void => {
    onLimit();

    controller.error(new Error('the model API sent a response past the guest limit'));
  };

  return new TransformStream({
    transform: (chunk, controller) => {
      responseBytes += chunk.byteLength;

      if (responseBytes > limits.responseBytes) {
        stop(controller);

        return;
      }

      const decoded = decoder.decode(chunk, { stream: true });

      // The event stream standard ends a line with CR, LF or CRLF. A CR at the end of a chunk ends
      // its line at once, because the package can stop reading on that event, so an LF that starts
      // the next chunk belongs to the same line end.
      const text = isAfterCR && decoded.startsWith('\n') ? decoded.slice(1) : decoded;

      if (decoded !== '') {
        isAfterCR = decoded.endsWith('\r');
      }

      let start = 0;

      for (const lineEnd of text.matchAll(lineEndPattern)) {
        const piece = text.slice(start, lineEnd.index);

        eventLength += piece.length + lineEnd[0].length;

        if (eventLength > limits.eventLength) {
          stop(controller);

          return;
        }

        const line = pieces.join('') + piece;

        pieces = [];
        start = lineEnd.index + lineEnd[0].length;

        if (line === '') {
          eventLength = 0;
        }

        takeLine(line);
      }

      const rest = text.slice(start);

      eventLength += rest.length;

      if (eventLength > limits.eventLength) {
        stop(controller);

        return;
      }

      if (rest !== '') {
        pieces.push(rest);
      }

      controller.enqueue(chunk);
    },

    // The package's own decoders end the last event when the stream ends, blank line or not.
    flush: () => {
      if (pieces.length > 0) {
        takeLine(pieces.join(''));
      }

      takeLine('');
    },
  });
}

// A blank line ends an event, and an event with no data field gives nothing.
function makeLineReader(collect: (data: unknown) => void): (line: string) => void {
  let dataLines: string[] = [];

  return (line) => {
    if (line === '') {
      if (dataLines.length > 0) {
        collect(parseEventData(dataLines.join('\n')));
      }

      dataLines = [];

      return;
    }

    if (line === 'data') {
      dataLines.push('');
    } else if (line.startsWith('data:')) {
      dataLines.push(line.slice('data:'.length).replace(/^ /u, ''));
    }
  };
}

function parseEventData(data: string): unknown {
  try {
    return JSON.parse(data);
  } catch {
    return null;
  }
}
