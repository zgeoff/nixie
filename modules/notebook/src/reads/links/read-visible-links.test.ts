import { expect, test } from 'bun:test';
import type { SubjectID } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { startNotebookTestHost } from '../../test-utils/start-notebook-test-host.ts';

type NoteID = SubjectID<'notebook.note'>;

async function setupTest() {
  const testHost = await startNotebookTestHost({ startMs: Date.parse('2031-05-02T08:00:00.000Z') });

  return {
    ...testHost,
    writeNote: (title: string, isPrivate = false) =>
      testHost.asAssistant('notebook.write', { title, body: 'Some words.', tags: [], isPrivate }),

    // The event that wrote a note's first version, for a link to cite.
    readWrittenEventID: async (noteID: string) => {
      const events = await testHost.readNotebookEvents();

      const written = events.find(
        (event) => event.kind === 'notebook.note-written' && event.subjectID === noteID,
      );

      invariant(written !== undefined, 'the note was written');

      return written.eventID;
    },

    // Reads a note as the owner, with how many reads the store ran for the call.
    readCounted: async (noteID: NoteID) => {
      const statements = testHost.recordStatements();

      const read = await testHost.owner().act('notebook.read', { noteID });

      const reads = statements.filter((statement) => statement.sql.startsWith('select'));

      invariant(read.kind === 'done' && read.value.kind === 'found', 'the owner may read the note');
      invariant(read.value.note.state !== 'forgotten', 'the note is kept');

      return {
        reasons: {
          links: read.value.note.links.map((link) => link.reason),
          linkedFrom: read.value.note.linkedFrom.map((link) => link.reason),
        },
        sources: read.sources,
        reads: reads.length,
      };
    },
  };
}

test('it reads 3 links each way in as many reads as 1, and counts the same sources', async () => {
  const ctx = await setupTest();
  const hub = await ctx.writeNote('Hub');

  const spokeIDs: string[] = [];

  for (const name of ['a', 'b', 'c']) {
    const spoke = await ctx.writeNote(`Spoke ${name}`);
    const eventID = await ctx.readWrittenEventID(spoke.noteID);

    spokeIDs.push(spoke.noteID);

    await ctx.asAssistant('notebook.link', {
      fromNoteID: hub.noteID,
      to: { kind: 'event', eventID },
      type: 'cites',
      reason: `out ${name}`,
    });

    await ctx.asAssistant('notebook.link', {
      fromNoteID: spoke.noteID,
      to: { kind: 'note', noteID: hub.noteID },
      type: 'related',
      reason: `in ${name}`,
    });

    ctx.clock.advance(1000);
  }

  const single = await ctx.writeNote('Single');
  const other = await ctx.writeNote('Other');
  const eventID = await ctx.readWrittenEventID(other.noteID);

  await ctx.asAssistant('notebook.link', {
    fromNoteID: single.noteID,
    to: { kind: 'event', eventID },
    type: 'cites',
    reason: 'out',
  });

  await ctx.asAssistant('notebook.link', {
    fromNoteID: other.noteID,
    to: { kind: 'note', noteID: single.noteID },
    type: 'related',
    reason: 'in',
  });

  const one = await ctx.readCounted(single.noteID);
  const three = await ctx.readCounted(hub.noteID);

  expect({ reasons: three.reasons, sources: three.sources }).toStrictEqual({
    reasons: {
      links: ['out a', 'out b', 'out c'],
      linkedFrom: ['in a', 'in b', 'in c'],
    },
    sources: [hub.noteID, ...spokeIDs].map((noteID) => ({ type: 'notebook.note', id: noteID })),
  });

  expect(three.reads).toBe(one.reads);
});

test('it keeps the open links of a note beside the ones it hides from the owner', async () => {
  const ctx = await setupTest();
  const hub = await ctx.writeNote('Hub');
  const open = await ctx.writeNote('Open');
  const secret = await ctx.writeNote('Secret', true);
  const opened = await ctx.writeNote('Opened later', true);
  const openedEventID = await ctx.readWrittenEventID(opened.noteID);
  const openEventID = await ctx.readWrittenEventID(open.noteID);

  await ctx.asAssistant('notebook.edit', { noteID: opened.noteID, isPrivate: false });

  for (const [index, to] of [
    { kind: 'note', noteID: secret.noteID } as const,
    { kind: 'event', eventID: openedEventID } as const,
    { kind: 'event', eventID: openEventID } as const,
    { kind: 'note', noteID: open.noteID } as const,
  ].entries()) {
    await ctx.asAssistant('notebook.link', {
      fromNoteID: hub.noteID,
      to,
      type: 'cites',
      reason: `link ${index}`,
    });

    ctx.clock.advance(1000);
  }

  const read = await ctx.readCounted(hub.noteID);

  expect(read.reasons).toStrictEqual({ links: ['link 2', 'link 3'], linkedFrom: [] });
});

test('it fails the read, naming the first damaged link', async () => {
  const ctx = await setupTest();
  const hub = await ctx.writeNote('Hub');

  for (const name of ['a', 'b', 'c']) {
    const spoke = await ctx.writeNote(`Spoke ${name}`);

    await ctx.asAssistant('notebook.link', {
      fromNoteID: hub.noteID,
      to: { kind: 'note', noteID: spoke.noteID },
      type: 'related',
    });

    ctx.clock.advance(1000);
  }

  const events = await ctx.readNotebookEvents();

  const linkIDs = events
    .filter((event) => event.kind === 'notebook.linked')
    .map((event) => event.eventID);

  await ctx.damagePayload(linkIDs[2] ?? '');
  await ctx.damagePayload(linkIDs[1] ?? '');

  const read = await ctx.owner().act('notebook.read', { noteID: hub.noteID });

  expect(read).toStrictEqual({
    kind: 'failed',
    actionID: expect.any(String),
    reason: expect.stringContaining(`notebook link ${linkIDs[1]} is damaged`),
  });
});
