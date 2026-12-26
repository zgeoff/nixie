import { expect, test } from 'bun:test';
import { startNotebookTestHost } from '../../test-utils/start-notebook-test-host.ts';

test('it shows when the assistant last read a note, and counts no read of the user', async () => {
  const ctx = await startNotebookTestHost();
  const written = await ctx.asAssistant('notebook.write', { title: 'Beds', body: 'x' });

  const noteID = written.noteID;
  const firstAtMs = ctx.clock.now();

  const first = await ctx.asAssistant('notebook.read', { noteID });

  ctx.clock.advance(1000);

  await ctx.asOwner('notebook.read', { noteID });

  const second = await ctx.asAssistant('notebook.read', { noteID });
  const refused = await ctx.asAssistantRefused('notebook.read', { noteID, part: 4 });

  const firstRead = first.kind === 'note' ? { readAtMs: first.readAtMs } : null;

  const secondRead =
    second.kind === 'note'
      ? { readAtMs: second.readAtMs, privateOpenedAtMs: second.privateOpenedAtMs }
      : null;

  expect({ first: firstRead, second: secondRead, refused }).toStrictEqual({
    first: { readAtMs: null },
    second: { readAtMs: firstAtMs, privateOpenedAtMs: null },
    refused: { kind: 'no-part', parts: 1 },
  });
});

test.each([1, 11, 21])(
  'it scrubs a note before it cuts the text around a match, %i characters into a secret',
  async (shown) => {
    const ctx = await startNotebookTestHost();

    const gap = 'a'.repeat(48 - shown);

    const written = await ctx.asAssistant('notebook.write', {
      title: 'Beds',
      body: `parsnips ${gap} marrow-bean-51-trellis by the old shed`,
    });

    ctx.writeSecret('marrow-bean-51-trellis');

    const read = await ctx.asAssistant('notebook.read', {
      noteID: written.noteID,
      find: 'parsnips',
    });

    expect(read).toMatchObject({
      body: `parsnips ${gap} [secret removed] by the old shed`,
      matches: [
        {
          part: 1,
          text: `parsnips ${gap} ${'[secret removed] by the old shed'.slice(0, shown)}…`,
        },
      ],
    });
  },
);

test.each([1, 11, 21])(
  'it scrubs a long note before it splits it into parts, %i characters into a secret',
  async (shown) => {
    const ctx = await startNotebookTestHost();

    // A part holds 20,000 bytes as JSON, with its two quotes.
    const start = 'a'.repeat(19_998 - shown);

    const written = await ctx.asAssistant('notebook.write', {
      title: 'Beds',
      body: `${start}marrow-bean-51-trellis${'b'.repeat(100)}`,
    });

    ctx.writeSecret('marrow-bean-51-trellis');

    const noteID = written.noteID;

    const first = await ctx.asAssistant('notebook.read', { noteID, part: 1 });
    const second = await ctx.asAssistant('notebook.read', { noteID, part: 2 });

    const bodies = [first, second].map((read) => (read.kind === 'note' ? read.body : null));

    expect({ whole: bodies.join(''), hasTwo: !bodies.includes('') }).toStrictEqual({
      whole: `${start}[secret removed]${'b'.repeat(100)}`,
      hasTwo: true,
    });
  },
);

test.each([
  [{ version: 9 }, { kind: 'no-version', version: 1 }],
  [{ find: 'peas' }, { kind: 'no-match', parts: 1 }],
] as const)('it refuses %p', async (input, refusal) => {
  const ctx = await startNotebookTestHost();
  const written = await ctx.asAssistant('notebook.write', { title: 'Beds', body: 'beans' });

  const noteID = written.noteID;

  const refused = await ctx.asAssistantRefused('notebook.read', { noteID, ...input });

  expect(refused).toStrictEqual(refusal);
});

test('it gives the links with part 1 alone, 25 each way with totals, and all with the whole text', async () => {
  const ctx = await startNotebookTestHost();

  const body = `${'beans '.repeat(4000)}\n\n${'peas '.repeat(100)}`;

  const written = await ctx.asAssistant('notebook.write', { title: 'Beds', body });

  const noteID = written.noteID;

  for (let count = 0; count < 26; count += 1) {
    const to = await ctx.writeLetter();

    await ctx.asAssistant('notebook.link', { fromNoteID: noteID, to, type: 'cites' });
  }

  const first = await ctx.asAssistant('notebook.read', { noteID });
  const second = await ctx.asAssistant('notebook.read', { noteID, part: 2 });
  const all = await ctx.asOwner('notebook.read', { noteID, part: 'all' });

  const pick = (read: typeof first) =>
    read.kind === 'note' ? [read.part, read.parts, read.links?.length, read.linkCount] : null;

  expect({
    first: pick(first),
    second: pick(second),
    all: pick(all),
    whole: all.kind === 'note' && all.body === body,
  }).toStrictEqual({
    first: [1, 2, 25, 26],
    second: [2, 2, undefined, undefined],
    all: [1, 1, 26, 26],
    whole: true,
  });
});

test('it marks a link whose reason is damaged, and still shows it', async () => {
  const ctx = await startNotebookTestHost({ hasDamage: true });
  const written = await ctx.asAssistant('notebook.write', { title: 'Beds', body: 'x' });

  const noteID = written.noteID;

  const to = await ctx.writeLetter();

  await ctx.asAssistant('notebook.link', { fromNoteID: noteID, to, type: 'cites', reason: 'seed' });
  await ctx.damageLinkReason(noteID);

  const read = await ctx.asOwner('notebook.read', { noteID });

  const links =
    read.kind === 'note'
      ? read.links?.map((link) => ({
          to: link.to,
          reason: link.reason,
          isReasonDamaged: link.isReasonDamaged,
          isGone: link.isGone,
        }))
      : null;

  expect({ links }).toStrictEqual({
    links: [
      {
        to: { type: 'letters.letter', id: to.id },
        reason: null,
        isReasonDamaged: true,
        isGone: false,
      },
    ],
  });
});
