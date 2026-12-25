// A program that answers any page with the given messages, as one would that a page took over. It
// takes the head and the page first, because the host's write fails once the program has ended.
export function buildAnswerGuest(answer: unknown, text: string): Uint8Array<ArrayBuffer> {
  const messages = JSON.stringify([JSON.stringify(answer), text]);

  return new TextEncoder().encode(`
    let input = Buffer.alloc(0);

    const hasPage = () => {
      const bodyAt = input.length < 4 ? Infinity : 4 + input.readUInt32BE(0);

      return input.length >= bodyAt + 4 && input.length >= bodyAt + 4 + input.readUInt32BE(bodyAt);
    };

    for await (const chunk of Bun.stdin.stream()) {
      input = Buffer.concat([input, chunk]);

      if (hasPage()) {
        break;
      }
    }

    if (!hasPage()) {
      process.exit(1);
    }

    const frames = ${messages}.map((message) => {
      const body = new TextEncoder().encode(message);
      const size = new Uint8Array(4);

      new DataView(size.buffer).setUint32(0, body.length);

      return new Blob([size, body]);
    });

    await Bun.write(Bun.stdout, new Blob(frames));
  `);
}
