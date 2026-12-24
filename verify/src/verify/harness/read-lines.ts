// Each line of a stream of text, and what follows the last line end.
export async function* readLines(
  stream: ReadableStream<Uint8Array<ArrayBuffer>>,
): AsyncGenerator<string, undefined> {
  let rest = '';

  for await (const chunk of stream.pipeThrough(new TextDecoderStream())) {
    const lines = (rest + chunk).split('\n');

    rest = lines.pop() ?? '';
    yield* lines;
  }

  if (rest !== '') {
    yield rest;
  }

  return undefined;
}
