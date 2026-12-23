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

  // Goes where the pier says, and its words say nothing of the pier.
  const watch = kit.operation({
    description: 'Watches a pier from now on.',
    input: z.object({ eventID: z.string() }),
    output: z.null(),
    impact: async (input, tx) => {
      const read = await tx.readPayload(input.eventID);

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

  const testHost = await startTestHost({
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

  return { ...testHost, you: testHost.capability() };
}

test('it erases the contacts that rulings and cards copied once their source is forgotten', async () => {
  const ctx = await setupTest();
  const built = await ctx.you.act('harbour.build', { site: 'https://tide.example' });

  invariant(built.kind === 'done', built.kind);

  await ctx.you.act('harbour.watch', { eventID: built.value.eventID });

  await ctx.you.act('kernel.forget', {
    subject: { type: 'harbour.pier', id: built.value.pierID },
  });

  const kept = [
    ...(await ctx.readKindPayloads('kernel.action-ruled')),
    ...(await ctx.readKindPayloads('kernel.action-described')),
  ];

  expect(JSON.stringify(kept)).not.toInclude('tide.example');
});
