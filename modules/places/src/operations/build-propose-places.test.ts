import { expect, test } from 'bun:test';
import { buildProposal } from '../test-utils/build-proposal.ts';
import { startPlacesHost } from '../test-utils/start-places-host.ts';

test('it puts a proposal on one card, and marks each place on a yes', async () => {
  const ctx = await startPlacesHost();
  const asked = await ctx.propose();
  const card = await ctx.readCard();

  const answered = await ctx.you.act('kernel.answer', {
    questionID: card.questionID,
    seenDescriptionVersion: card.version,
    choice: 'approve',
  });

  const entries = await ctx.readEntries();

  expect({
    asked: asked.kind,
    drawn: card.drawn,
    answered: answered.kind,
    entries,
  }).toMatchObject({
    asked: 'asked',
    drawn: {
      sentence: 'Mark a place known and block 1',
      fields: [
        {
          label: 'Places',
          value:
            'Know shop.example (The shop): You order here.\nBlock ads.example and every subdomain: It follows you around.',
          edit: { path: ['places'], kind: 'list' },
        },
      ],
    },
    answered: 'done',
    entries: ['known shop.example', 'blocked ads.example'],
  });
});

test('it marks only the places you left on the card', async () => {
  const ctx = await startPlacesHost();

  await ctx.propose();

  const card = await ctx.readCard();

  await ctx.you.act('kernel.answer', {
    questionID: card.questionID,
    seenDescriptionVersion: card.version,
    choice: 'approve',
    edits: [{ path: ['places'], value: buildProposal().places.slice(1) }],
  });

  const entries = await ctx.readEntries();

  expect(entries).toStrictEqual(['blocked ads.example']);
});

test('it says on the card that a yes lifts a block, and names that effect only then', async () => {
  const ctx = await startPlacesHost();

  await ctx.block('shop.example');
  await ctx.propose();

  const card = await ctx.readCard();

  expect({ fields: card.drawn.fields, detail: card.detail }).toMatchObject({
    fields: [
      {
        label: 'Places',

        // the entry keeps the name it has, so the card gives no new one
        value:
          'Know shop.example: You order here.\nBlock ads.example and every subdomain: It follows you around.',
      },
      {
        label: 'Lifts a block',
        value: 'You blocked shop.example. Your yes lets nixie reach it again.',
      },
    ],
    detail: { effects: ['places.propose', 'places.lift-block'] },
  });
});

test('it draws the card again when you block a proposed place while it waits', async () => {
  const ctx = await startPlacesHost();

  await ctx.propose();

  const card = await ctx.readCard();

  await ctx.block('shop.example');

  const answered = await ctx.you.act('kernel.answer', {
    questionID: card.questionID,
    seenDescriptionVersion: card.version,
    choice: 'approve',
  });

  const entries = await ctx.readEntries();

  expect({ answered, entries }).toMatchObject({
    answered: { kind: 'done', value: { kind: 'stale' } },
    entries: ['blocked shop.example'],
  });
});

test('it refuses a whole proposal before a card, and names each bad place', async () => {
  const ctx = await startPlacesHost();

  const why = 'You asked.';

  const proposed = await ctx.assistant.act('places.propose', {
    places: [
      { place: 'shop.example', level: 'known', why },
      { place: 'Sam <sam@shop.example>', level: 'known', why },
      { place: '*.co.uk', level: 'known', why },
      { place: 'robin@home.example', level: 'blocked', why },
      { place: 'https://www.shop.example', level: 'blocked', why },
    ],
  });

  const questions = await ctx.you.act('kernel.questions', { state: 'open' });

  expect({ proposed, questions }).toMatchObject({
    proposed: {
      kind: 'refused',
      refusal: {
        kind: 'refused-places',
        places: [
          { kind: 'unreadable', place: 'Sam <sam@shop.example>' },
          { kind: 'public-suffix', place: '*.co.uk' },
          { kind: 'yours', place: 'robin@home.example' },
          { kind: 'twice', place: 'shop.example' },
        ],
      },
    },
    questions: { kind: 'done', value: [] },
  });
});
