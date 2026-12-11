// Passes every byte of a server-sent event stream on unchanged, and hands the parsed data of each
// event to `collect` as the event ends. Data that is not JSON is null.
export function buildEventTap(
  collect: (data: unknown) => void,
): TransformStream<Uint8Array, Uint8Array> {
  const decoder = new TextDecoder();

  let pending = '';

  return new TransformStream({
    transform: (chunk, controller) => {
      controller.enqueue(chunk);

      pending += decoder.decode(chunk, { stream: true });

      const events = pending.split(/\r?\n\r?\n/u);

      pending = events.pop() ?? '';

      for (const event of events) {
        collect(parseEventData(event));
      }
    },
  });
}

function parseEventData(event: string): unknown {
  const data = event
    .split(/\r?\n/u)
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice('data:'.length).replace(/^ /u, ''))
    .join('\n');

  try {
    return JSON.parse(data);
  } catch {
    return null;
  }
}
