import { expect, test } from 'bun:test';
import { startNotebookTestHost } from '../test-utils/start-notebook-test-host.ts';

function setupTest() {
  return startNotebookTestHost({ startMs: Date.parse('2031-05-02T08:00:00.000Z') });
}

test('it refuses a part-of link that would make a note part of itself through a chain', async () => {
  const ctx = await setupTest();

  const shed = await ctx.asOwner('notebook.write', {
    title: 'Shed',
    body: 'Back of the garden.',
    tags: [],
    isPrivate: false,
  });

  const shelf = await ctx.asOwner('notebook.write', {
    title: 'Shelf',
    body: 'Left wall.',
    tags: [],
    isPrivate: false,
  });

  const box = await ctx.asOwner('notebook.write', {
    title: 'Seed box',
    body: 'Tin with a red lid.',
    tags: [],
    isPrivate: false,
  });

  await ctx.asOwner('notebook.link', {
    fromNoteID: box.noteID,
    to: { kind: 'note', noteID: shelf.noteID },
    type: 'part-of',
  });

  await ctx.asOwner('notebook.link', {
    fromNoteID: shelf.noteID,
    to: { kind: 'note', noteID: shed.noteID },
    type: 'part-of',
  });

  const linked = await ctx.asOwnerRefused('notebook.link', {
    fromNoteID: shed.noteID,
    to: { kind: 'note', noteID: box.noteID },
    type: 'part-of',
  });

  expect(linked).toStrictEqual({ kind: 'cycle', noteIDs: [shed.noteID, box.noteID] });
});

test('it refuses a part-of link back to a note that is already part of the other', async () => {
  const ctx = await setupTest();

  const shelf = await ctx.asOwner('notebook.write', {
    title: 'Shelf',
    body: 'Left wall.',
    tags: [],
    isPrivate: false,
  });

  const box = await ctx.asOwner('notebook.write', {
    title: 'Seed box',
    body: 'Tin with a red lid.',
    tags: [],
    isPrivate: false,
  });

  await ctx.asOwner('notebook.link', {
    fromNoteID: box.noteID,
    to: { kind: 'note', noteID: shelf.noteID },
    type: 'part-of',
  });

  const linked = await ctx.asOwnerRefused('notebook.link', {
    fromNoteID: shelf.noteID,
    to: { kind: 'note', noteID: box.noteID },
    type: 'part-of',
  });

  expect(linked).toStrictEqual({ kind: 'cycle', noteIDs: [shelf.noteID, box.noteID] });
});

test('it allows a related link that runs against a part-of link', async () => {
  const ctx = await setupTest();

  const shelf = await ctx.asOwner('notebook.write', {
    title: 'Shelf',
    body: 'Left wall.',
    tags: [],
    isPrivate: false,
  });

  const box = await ctx.asOwner('notebook.write', {
    title: 'Seed box',
    body: 'Tin with a red lid.',
    tags: [],
    isPrivate: false,
  });

  await ctx.asOwner('notebook.link', {
    fromNoteID: box.noteID,
    to: { kind: 'note', noteID: shelf.noteID },
    type: 'part-of',
  });

  const linked = await ctx.asOwner('notebook.link', {
    fromNoteID: shelf.noteID,
    to: { kind: 'note', noteID: box.noteID },
    type: 'related',
  });

  expect(linked).toStrictEqual({
    kind: 'linked',
    linkID: expect.any(String),
    noteIDs: [shelf.noteID, box.noteID],
  });
});

test('it refuses the owner a link to a private note as if the note did not exist', async () => {
  const ctx = await setupTest();

  const open = await ctx.asAssistant('notebook.write', {
    title: 'Holiday',
    body: 'Coast in June.',
    tags: [],
    isPrivate: false,
  });

  const secret = await ctx.asAssistant('notebook.write', {
    title: 'Surprise',
    body: 'Book the cabin.',
    tags: [],
    isPrivate: true,
  });

  const linked = await ctx.asOwnerRefused('notebook.link', {
    fromNoteID: open.noteID,
    to: { kind: 'note', noteID: secret.noteID },
    type: 'related',
  });

  expect(linked).toStrictEqual({ kind: 'not-found', which: 'to', noteIDs: [open.noteID] });
});

test('it refuses the owner a link to a version written while its note was private', async () => {
  const ctx = await setupTest();

  const draft = await ctx.asAssistant('notebook.write', {
    title: 'Gift ideas',
    body: 'A kite for the birthday.',
    tags: [],
    isPrivate: true,
  });

  const history = await ctx.readHistory();

  const cited = history.find(
    (found) => found.kind === 'notebook.note-written' && found.subjectID === draft.noteID,
  );

  await ctx.asAssistant('notebook.edit', {
    noteID: draft.noteID,
    body: 'Ask about the weekend.',
    isPrivate: false,
  });

  const open = await ctx.asOwner('notebook.write', {
    title: 'Week plan',
    body: 'Errands.',
    tags: [],
    isPrivate: false,
  });

  const linked = await ctx.asOwnerRefused('notebook.link', {
    fromNoteID: open.noteID,
    to: { kind: 'event', eventID: cited?.eventID ?? '' },
    type: 'cites',
  });

  expect(linked).toStrictEqual({ kind: 'not-found', which: 'to', noteIDs: [open.noteID] });
});

test('it refuses the owner a link to an event of a private note as if the event did not exist', async () => {
  const ctx = await setupTest();

  const hidden = await ctx.asAssistant('notebook.write', {
    title: 'Surprise',
    body: 'Party on Friday.',
    tags: [],
    isPrivate: true,
  });

  const open = await ctx.asOwner('notebook.write', {
    title: 'Week plan',
    body: 'Errands.',
    tags: [],
    isPrivate: false,
  });

  const history = await ctx.readHistory();

  const cited = history.find(
    (found) => found.kind === 'notebook.note-written' && found.subjectID === hidden.noteID,
  );

  const linked = await ctx.asOwnerRefused('notebook.link', {
    fromNoteID: open.noteID,
    to: { kind: 'event', eventID: cited?.eventID ?? '' },
    type: 'cites',
  });

  expect(linked).toStrictEqual({ kind: 'not-found', which: 'to', noteIDs: [open.noteID] });
});

test('it names both notes a link joins as sources of the link', async () => {
  const ctx = await setupTest();
  const from = await ctx.asAssistant('notebook.write', { title: 'Flat', body: 'Rent.' });
  const to = await ctx.asAssistant('notebook.write', { title: 'Landlord', body: 'Name.' });

  const result = await ctx.assistant().act('notebook.link', {
    fromNoteID: from.noteID,
    to: { kind: 'note', noteID: to.noteID },
    type: 'related',
  });

  expect(result).toMatchObject({
    sources: [
      { type: 'notebook.note', id: from.noteID },
      { type: 'notebook.note', id: to.noteID },
    ],
  });
});

test('it refuses a link that was already made, and names both notes', async () => {
  const ctx = await setupTest();
  const from = await ctx.asAssistant('notebook.write', { title: 'Flat', body: 'Rent.' });
  const to = await ctx.asAssistant('notebook.write', { title: 'Landlord', body: 'Name.' });

  const input = {
    fromNoteID: from.noteID,
    to: { kind: 'note' as const, noteID: to.noteID },
    type: 'related' as const,
  };

  const linked = await ctx.asAssistant('notebook.link', input);
  const result = await ctx.assistant().act('notebook.link', { ...input, reason: 'same street' });

  expect(result).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: {
      kind: 'already-linked',
      linkID: linked.linkID,
      noteIDs: [from.noteID, to.noteID],
    },
    sentence: 'The two are linked that way already.',
    isPrivate: true,
  });
});

test('it refuses a link from a note to itself', async () => {
  const ctx = await setupTest();
  const note = await ctx.asAssistant('notebook.write', { title: 'Flat', body: 'Rent.' });

  const result = await ctx.assistant().act('notebook.link', {
    fromNoteID: note.noteID,
    to: { kind: 'note', noteID: note.noteID },
    type: 'related',
    reason: 'see above',
  });

  expect(result).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'same-note', noteIDs: [note.noteID] },
    sentence: 'A note cannot link to itself.',
    isPrivate: true,
  });
});

test('it keeps the refusal of a part-of link as a cycle private', async () => {
  const ctx = await setupTest();
  const room = await ctx.asAssistant('notebook.write', { title: 'Room', body: 'Desk.' });
  const house = await ctx.asAssistant('notebook.write', { title: 'House', body: 'Rooms.' });

  await ctx.asAssistant('notebook.link', {
    fromNoteID: room.noteID,
    to: { kind: 'note', noteID: house.noteID },
    type: 'part-of',
  });

  const result = await ctx.assistant().act('notebook.link', {
    fromNoteID: house.noteID,
    to: { kind: 'note', noteID: room.noteID },
    type: 'part-of',
    reason: 'the house is in the room',
  });

  expect(result).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'cycle', noteIDs: [house.noteID, room.noteID] },
    sentence: 'A note cannot be part of itself through another note.',
    isPrivate: true,
  });
});

test('it names only the from-note when the owner links to a private note', async () => {
  const ctx = await setupTest();

  const hidden = await ctx.asAssistant('notebook.write', {
    title: 'Surprise',
    body: 'Party on Friday.',
    isPrivate: true,
  });

  const open = await ctx.asOwner('notebook.write', { title: 'Week plan', body: 'Errands.' });

  const result = await ctx.owner().act('notebook.link', {
    fromNoteID: open.noteID,
    to: { kind: 'note', noteID: hidden.noteID },
    type: 'related',
  });

  expect(result).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'not-found', which: 'to', noteIDs: [open.noteID] },
    sentence: 'What the link goes to is not there.',
    isPrivate: true,
  });
});

test('it draws a link to an event as a link from a note to an event', async () => {
  const ctx = await setupTest();
  const note = await ctx.asAssistant('notebook.write', { title: 'Flat', body: 'Rent.' });

  const card = await ctx.describeLink({
    fromNoteID: note.noteID,
    to: { kind: 'event', eventID: 'event-1' },
    type: 'cites',
  });

  expect(card).toStrictEqual({
    sentence: 'Link a note to an event',
    fields: [],
    approveLabel: 'Link note',
    basis: 'from active at version 1; to unseen',
  });
});

test('it closes the card of a held link once the target note changed', async () => {
  const ctx = await setupTest();
  const from = await ctx.asOwner('notebook.write', { title: 'Flat', body: 'Rent.' });
  const to = await ctx.asOwner('notebook.write', { title: 'Landlord', body: 'Name.' });

  await ctx.holdForOwner('notebook.link', {
    fromNoteID: from.noteID,
    to: { kind: 'note', noteID: to.noteID },
    type: 'related',
  });

  await ctx.asOwner('notebook.edit', { noteID: to.noteID, body: 'Name and number.' });

  const cards = await ctx.countOpenCards();
  const heard = await ctx.readLateResults();

  expect({ cards, heard }).toStrictEqual({
    cards: 0,
    heard: [
      {
        kind: 'withdrawn',
        actionID: expect.any(String),
        by: { kind: 'changed', subject: { type: 'notebook.note', id: to.noteID } },
      },
    ],
  });
});

test('it closes the card of a held link to an event once the note of the event is forgotten', async () => {
  const ctx = await setupTest();
  const from = await ctx.asOwner('notebook.write', { title: 'Flat', body: 'Rent.' });
  const cited = await ctx.asOwner('notebook.write', { title: 'Landlord', body: 'Name.' });
  const history = await ctx.readHistory();

  const event = history.find((found) => found.subjectID === cited.noteID);

  await ctx.holdForOwner('notebook.link', {
    fromNoteID: from.noteID,
    to: { kind: 'event', eventID: event?.eventID ?? '' },
    type: 'cites',
  });

  await ctx.asOwner('notebook.forget', { noteID: cited.noteID, version: 1 });

  const cards = await ctx.countOpenCards();

  expect(cards).toBe(0);
});

test('it asks nobody about a link to a note that is not there', async () => {
  const ctx = await setupTest();
  const note = await ctx.asOwner('notebook.write', { title: 'Flat', body: 'Rent.' });
  const gone = await ctx.asOwner('notebook.write', { title: 'Shed', body: 'Paint.' });

  await ctx.asOwner('notebook.forget', { noteID: gone.noteID, version: 1 });

  const before = ctx.readJudged().length;

  const refused = await ctx.asAssistantRefused('notebook.link', {
    fromNoteID: note.noteID,
    to: { kind: 'note', noteID: gone.noteID },
    type: 'related',
  });

  expect({ refused, judged: ctx.readJudged().length - before }).toStrictEqual({
    refused: { kind: 'not-found', which: 'to', noteIDs: [note.noteID] },
    judged: 0,
  });
});

test('it offers a link to the rules as a change that cannot be undone', async () => {
  const ctx = await setupTest();
  const shop = await ctx.asAssistant('notebook.write', { title: 'Shop', body: 'Oats.', tags: [] });

  const meals = await ctx.asAssistant('notebook.write', {
    title: 'Meals',
    body: 'Porridge.',
    tags: [],
  });

  await ctx.asAssistant('notebook.link', {
    fromNoteID: meals.noteID,
    to: { kind: 'note', noteID: shop.noteID },
    type: 'related',
  });

  const judged = ctx.readJudged().filter((call) => call.operation === 'notebook.link');

  expect(judged).toContainEqual({ operation: 'notebook.link', undoable: false });
});
