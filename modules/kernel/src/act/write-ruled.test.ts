import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';

async function setupTest() {
  const kit = defineFeature<object>()({
    name: 'harbour',
    subjects: { pier: { shortIDPrefix: 'pir' } },
    migrations: [],
  });

  const build = kit.operation({
    description: 'Builds a pier.',
    input: z.object({ site: z.string() }),
    output: z.object({ pierID: z.string(), eventID: z.string() }),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Build a pier.', fields: [] }),
    apply: async (tx, input) => {
      const subject = tx.newSubject('harbour.pier');

      const built = await tx.append({
        kind: 'harbour.built',
        subject,
        payload: { site: input.site },
      });

      return done({ pierID: subject.id, eventID: built.eventID });
    },
  });

  const moved = new Map<string, string>();

  // Goes where the pier says, or the one it moved to, and its words say nothing of the pier.
  const watch = kit.operation({
    description: 'Watches a pier from now on.',
    input: z.object({ eventID: z.string() }),
    output: z.null(),
    impact: async (input, tx) => {
      const read = await tx.readPayload(moved.get(input.eventID) ?? input.eventID);

      return {
        changesData: true,
        undoable: true,
        destinations: [],
        widensAccess: false,
        contacts: read.kind === 'present' ? [z.string().parse(read.payload['site'])] : [],
      };
    },
    describe: () => ({ sentence: 'Watch it.', fields: [] }),
    apply: () => Promise.resolve(done(null)),
  });

  const asks = { isAsking: false };

  const testHost = await startTestHost({
    policy: (_wired, input) =>
      Promise.resolve({
        kind: asks.isAsking && input.operation === 'harbour.watch' ? 'ask' : 'allow',
        reason: { text: 'as the test says', credits: [] },
      }),
    features: [
      kit.feature({
        operations: { 'harbour.build': build, 'harbour.watch': watch },

        // A feature may append only a kind that something reads.
        inMemory: [
          { name: 'harbour.piers', kinds: ['harbour.built'], apply: () => {}, forget: () => {} },
        ],
      }),
    ],
  });

  return {
    ...testHost,
    moved,
    asks,
    you: testHost.capability(),

    // Everything the log keeps of what the actions did, as text.
    readKept: async () => {
      const kept = [
        ...(await testHost.readKindPayloads('kernel.action-ruled')),
        ...(await testHost.readKindPayloads('kernel.action-described')),
        ...(await testHost.readKindPayloads('kernel.action-settled')),
        ...(await testHost.readKindPayloads('kernel.question-raised')),
      ];

      return JSON.stringify(kept);
    },
  };
}

test('it erases the contacts that rulings and cards copied once their source is forgotten', async () => {
  const ctx = await setupTest();
  const built = await ctx.you.act('harbour.build', { site: 'https://tide.example' });

  invariant(built.kind === 'done', built.kind);

  await ctx.you.act('harbour.watch', { eventID: built.value.eventID });

  const before = await ctx.readKept();

  await ctx.you.act('kernel.forget', {
    subject: { type: 'harbour.pier', id: built.value.pierID },
  });

  const after = await ctx.readKept();

  expect({
    before: before.includes('tide.example'),
    after: after.includes('tide.example'),
  }).toStrictEqual({ before: true, after: false });
});

test('it erases the contacts that a stale answer copied from a second source', async () => {
  const ctx = await setupTest();
  const first = await ctx.you.act('harbour.build', { site: 'https://tide.example' });
  const second = await ctx.you.act('harbour.build', { site: 'https://moved.example' });

  invariant(first.kind === 'done' && second.kind === 'done', 'both piers are built');

  ctx.asks.isAsking = true;

  await ctx.you.act('harbour.watch', { eventID: first.value.eventID });

  const listed = await ctx.you.act('kernel.questions', { state: 'open' });

  invariant(listed.kind === 'done', listed.kind);

  const [card] = listed.value;

  invariant(card?.description.kind === 'drawn', 'one card is open and drawn');

  ctx.moved.set(first.value.eventID, second.value.eventID);

  const answered = await ctx.you.act('kernel.answer', {
    questionID: card.id,
    choice: 'approve',
    seenDescriptionVersion: card.description.version,
  });

  const before = await ctx.readKept();

  await ctx.you.act('kernel.forget', {
    subject: { type: 'harbour.pier', id: second.value.pierID },
  });

  const after = await ctx.readKept();

  expect({
    answered: answered.kind === 'done' && answered.value.kind,
    before: before.includes('moved.example'),
    after: after.includes('moved.example'),
  }).toStrictEqual({ answered: 'stale', before: true, after: false });
});
