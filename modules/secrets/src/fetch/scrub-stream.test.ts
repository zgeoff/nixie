import { expect, test } from 'bun:test';
import { buildValueForms } from '../scrub/build-value-forms.ts';
import { scrubBytes } from '../scrub/scrub-bytes.ts';
import { scrubStream } from './scrub-stream.ts';

function setupTest(value: string) {
  const forms = buildValueForms(value);

  const readChunks = async (chunks: readonly Uint8Array[]): Promise<string> => {
    const body = new ReadableStream<Uint8Array>({
      start: (controller) => {
        for (const chunk of chunks) {
          controller.enqueue(chunk);
        }

        controller.close();
      },
    });

    const buffer = await new Response(scrubStream(body, forms)).arrayBuffer();

    return Buffer.from(buffer).toString('latin1');
  };

  return {
    readChunks,

    // What the stream gives when it is split in two at each byte.
    readEverySplit: async (text: string) => {
      const bytes = Buffer.from(text);
      const splits: string[] = [];

      for (let at = 0; at <= bytes.length; at += 1) {
        const split = await readChunks([bytes.subarray(0, at), bytes.subarray(at)]);

        splits.push(split);

        // Bun can hold the buffers of many splits in a busy worker. Collect after each batch.
        if (splits.length % 64 === 0) {
          Bun.gc(true);
        }
      }

      return splits;
    },
    readByteByByte: (text: string) =>
      readChunks(Array.from(Buffer.from(text), (byte) => Uint8Array.of(byte))),
    scrubWhole: (text: string) =>
      Buffer.from(scrubBytes(Buffer.from(text), forms)).toString('latin1'),
  };
}

test.each([
  { form: 'as it is', write: (value: string) => value },
  { form: 'percent-encoded', write: (value: string) => encodeURIComponent(value) },
  {
    form: 'percent-encoded in lower case',
    write: (value: string) =>
      encodeURIComponent(value).replaceAll(/%[\dA-F]{2}/gu, (escape) => escape.toLowerCase()),
  },
  {
    form: 'percent-encoded whole',
    write: (value: string) =>
      Buffer.from(value)
        .toString('hex')
        .replaceAll(/../gu, (hex) => `%${hex}`),
  },
  {
    form: 'in form encoding',
    write: (value: string) => new URLSearchParams({ x: value }).toString().slice(2),
  },
  { form: 'in JSON', write: (value: string) => JSON.stringify(value) },
  {
    form: 'in JSON with escaped slashes and letters outside ASCII',
    write: (value: string) =>
      JSON.stringify(value)
        .replaceAll('/', String.raw`\/`)
        .replaceAll('é', ['\\', 'u00E9'].join('')),
  },
  {
    form: 'in JSON with every character escaped',
    write: (value: string) =>
      Buffer.from(value, 'utf16le')
        .swap16()
        .toString('hex')
        .replaceAll(/.{4}/gu, (hex) => ['\\', 'u', hex].join('')),
  },
  {
    form: 'in HTML with every character by number',
    write: (value: string) =>
      Array.from(value, (char) => `&#${String(char.codePointAt(0))};`).join(''),
  },
  { form: 'in HTML', write: (value: string) => Bun.escapeHTML(value) },
  {
    form: 'in HTML by number',
    write: (value: string) =>
      value.replaceAll(/[^\w ]/gu, (char) => `&#x${(char.codePointAt(0) ?? 0).toString(16)};`),
  },
  { form: 'in base64', write: (value: string) => Buffer.from(value).toString('base64') },
  {
    form: 'in base64 after 1 byte',
    write: (value: string) => Buffer.from(`:${value}:`).toString('base64'),
  },
  {
    form: 'in URL-safe base64 after 2 bytes',
    write: (value: string) => Buffer.from(`u:${value}:`).toString('base64url'),
  },
])('it scrubs a value $form, wherever the stream splits it', async (row) => {
  // The three > and three ? give + and / in base64 and - and _ in base64url at every alignment.
  const value = String.raw`Go>>>???/"é"<&+ \1`;
  const ctx = setupTest(value);
  const text = `before ${row.write(value)} after ${row.write(value)}`;
  const whole = ctx.scrubWhole(text);

  const splits = await ctx.readEverySplit(text);
  const single = await ctx.readByteByByte(text);

  expect({ marks: whole.split('[secret removed]').length - 1, splits, single }).toStrictEqual({
    marks: 2,
    splits: splits.map(() => whole),
    single: whole,
  });
});

test.each(['4000001234567899', '4000 0012-3456%207899', '4000\u{A0}0012.3456 - 7899'])(
  'it scrubs the number %s with its gaps, wherever the stream splits it',
  async (text) => {
    const ctx = setupTest('4000001234567899');

    const splits = await ctx.readEverySplit(`n=${text}.`);

    expect(splits).toSatisfyAll((split) => split === 'n=[secret removed].');
  },
);

test.each([
  { form: 'in base64', write: (value: string) => Buffer.from(value).toString('base64url') },
  {
    form: 'in HTML by number',
    write: (value: string) =>
      Array.from(value, (char) => `&#${String(char.codePointAt(0))};`).join(''),
  },
])('it scrubs a number that was kept with its gaps, and one without, $form', async (row) => {
  const ctx = setupTest('4000 0012-3456 7899');

  const splits = await ctx.readEverySplit(
    `${row.write('4000 0012-3456 7899')},${row.write('4000001234567899')}`,
  );

  expect(splits).toSatisfyAll((split) => split === '[secret removed],[secret removed]');
});

// An engine that tries every way to read these would outlast the test.
test.each([
  { name: 'letters outside ASCII', value: 'é'.repeat(60), text: '&#233;'.repeat(59) },
  { name: 'backslashes', value: '\\'.repeat(60), text: '\\'.repeat(90) },
  {
    name: 'backslashes and quotes',
    value: String.raw`\"`.repeat(40),
    text: String.raw`\\"`.repeat(39),
  },
])('it reads a text that is nearly a value of $name', async (row) => {
  const ctx = setupTest(`${row.value}end`);
  const text = `${row.text} no`;

  const passed = await ctx.readChunks([Buffer.from(text)]);

  expect(passed).toBe(text);
});

test('it gives what one scrub gives for a value that begins again inside itself', async () => {
  const ctx = setupTest('ababab-ababac');
  const text = 'abababab-ababac ababab-ababab-ababac ababab-abab';

  const splits = await ctx.readEverySplit(text);

  expect([...splits, ctx.scrubWhole(text)]).toSatisfyAll(
    (split) => split === 'ab[secret removed] ababab-[secret removed] ababab-abab',
  );
});

test('it passes on a stream that ends inside the value', async () => {
  const ctx = setupTest('garden-secret-value');

  const text = await ctx.readChunks([Buffer.from('a garden-sec'), Buffer.from('ret')]);

  expect(text).toBe('a garden-secret');
});

test('it passes an event on before the next one arrives', async () => {
  const feed = new TransformStream<Uint8Array, Uint8Array>();

  const writer = feed.writable.getWriter();
  const reader = scrubStream(feed.readable, buildValueForms('garden-secret-value')).getReader();

  void writer.write(Buffer.from('data: garden-secret-value grows\n\n'));

  const first = await reader.read();

  expect(Buffer.from(first.value ?? []).toString()).toBe('data: [secret removed] grows\n\n');
});

test('it passes a single event larger than 1 MiB', async () => {
  const ctx = setupTest('garden-secret-value');
  const event = Buffer.alloc(1024 * 1024 + 8, 'a');

  const text = await ctx.readChunks([event.subarray(0, 1000), event.subarray(1000)]);

  expect(text).toHaveLength(event.byteLength);
});
