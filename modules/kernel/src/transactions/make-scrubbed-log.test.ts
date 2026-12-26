import { expect, test } from 'bun:test';
import { z } from 'zod';
import { scrubJSONObject } from '../act/scrub-json.ts';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';

async function setupTest() {
  const keepInput = z.object({ text: z.string() });

  const kit = defineFeature<object>()({
    name: 'shed',
    subjects: { note: { shortIDPrefix: 'nte', forget: 'plain' } },
    migrations: [],
  });

  const feature = kit.feature({
    operations: {
      'shed.keep': kit.operation({
        description: 'Keeps a note.',
        input: keepInput,
        output: z.object({}),
        impact: () => ({
          changesData: true,
          undoable: false,
          destinations: [],
          widensAccess: false,
        }),
        describe: () => ({ sentence: 'Keep a note', fields: [] }),
        apply: async (tx, input) => {
          await tx.append({
            kind: 'shed.kept',
            subject: tx.newSubject('shed.note'),
            copies: [],
            payload: { text: input.text },
          });

          return done({});
        },
      }),
    },
    projections: [
      kit.projection({
        name: 'notes',
        version: 1,
        kinds: ['shed.kept'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
  });

  const host = await startTestHost({
    features: [feature],
    scrubPayload: (event) =>
      scrubJSONObject(event.payload, (text) => text.replaceAll('turnip-7', '[cut]')),
  });

  return { host };
}

test("it scrubs the payload of a feature's event and of the kernel's own", async () => {
  const ctx = await setupTest();
  const kept = await ctx.host.capability().actByName('shed.keep', { text: 'key turnip-7' }, {});

  const events = {
    feature: await ctx.host.readKindPayloads('shed.kept'),
    started: await ctx.host.readKindPayloads('kernel.action-started'),
  };

  expect({ kept: kept.kind, events }).toMatchObject({
    kept: 'done',
    events: {
      feature: [{ kind: 'present', payload: { text: 'key [cut]' } }],
      started: [{ kind: 'present', payload: { input: { text: 'key [cut]' } } }],
    },
  });
});
