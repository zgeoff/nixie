const lineEndPattern = /\r\n|\r|\n/u;

// Passes every byte of a server-sent event stream on unchanged, and hands the parsed data of each
// event to `collect` as the event ends. Data that is not JSON is null.
export function buildEventTap(
  collect: (data: unknown) => void,
): TransformStream<Uint8Array, Uint8Array> {
  const decoder = new TextDecoder();

  const takeLine = makeLineReader(collect);
  let pending = '';
  let isAfterCR = false;

  return new TransformStream({
    transform: (chunk, controller) => {
      controller.enqueue(chunk);

      const decoded = decoder.decode(chunk, { stream: true });

      if (decoded === '') {
        return;
      }

      // The event stream standard ends a line with CR, LF or CRLF. A CR at the end of a chunk ends
      // its line at once, because the package can stop reading on that event, so an LF that starts
      // the next chunk belongs to the same line end.
      const text = isAfterCR && decoded.startsWith('\n') ? decoded.slice(1) : decoded;

      isAfterCR = decoded.endsWith('\r');

      const lines = (pending + text).split(lineEndPattern);

      pending = lines.pop() ?? '';

      for (const line of lines) {
        takeLine(line);
      }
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
