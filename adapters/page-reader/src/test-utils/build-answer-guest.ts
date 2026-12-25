// A program that answers any page with the given messages, as one would that a page took over.
export function buildAnswerGuest(answer: unknown, text: string): Uint8Array<ArrayBuffer> {
  const messages = JSON.stringify([JSON.stringify(answer), text]);

  return new TextEncoder().encode(`
    const frames = ${messages}.map((message) => {
      const body = new TextEncoder().encode(message);
      const size = new Uint8Array(4);

      new DataView(size.buffer).setUint32(0, body.length);

      return new Blob([size, body]);
    });

    await Bun.write(Bun.stdout, new Blob(frames));
  `);
}
