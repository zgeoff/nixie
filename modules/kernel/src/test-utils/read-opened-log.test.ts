import { expect, test } from 'bun:test';
import { seedDamagedPayload } from '@heynixie/events/test-utils';
import type { NewEvent } from '../core-tier/types.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from './start-test-host.ts';

async function setupTest() {
  const kit = defineFeature()({
    name: 'garden',
    subjects: { note: { shortIDPrefix: 'nte' } },
    migrations: [],
  });

  const garden = kit.feature({
    operations: {},
    projections: [
      kit.projection({
        name: 'notes',
        version: 1,
        kinds: ['garden.noted', 'garden.copied'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
  });

  const testHost = await startTestHost({ features: [garden] });

  return {
    ...testHost,
    writeNote: (id: string, parts: Pick<NewEvent, 'payload' | 'attachments'>) =>
      testHost.write(garden, (tx) =>
        tx.append({ kind: 'garden.noted', subject: { type: 'garden.note', id }, ...parts }),
      ),
    writeNotes: (count: number) =>
      testHost.write(garden, async (tx) => {
        for (let index = 0; index < count; index += 1) {
          await tx.append({
            kind: 'garden.noted',
            subject: { type: 'garden.note', id: `note-${index}` },
            payload: { index },
          });
        }
      }),
    writeDerived: (eventID: string, text: string) =>
      testHost.write(garden, (tx) =>
        tx.derived.put({
          eventID,
          name: 'phrases',
          producer: 'encoder-1',
          bytes: new TextEncoder().encode(text),
        }),
      ),
    forgetNote: (id: string) =>
      testHost.write(garden, (tx) => tx.forget({ type: 'garden.note', id })),
  };
}

test('it opens the payload, the attachments and the derived parts of an event', async () => {
  const ctx = await setupTest();

  const noted = await ctx.writeNote('gate', {
    payload: { text: 'The gate is green.' },
    attachments: [
      { attachmentID: 'sketch', bytes: new TextEncoder().encode('A sketch of the gate.') },
    ],
  });

  await ctx.writeDerived(noted.eventID, 'green gate');

  const events = await ctx.readOpenedLog();

  expect(events).toStrictEqual([
    {
      kind: 'garden.noted',
      texts: ['{"text":"The gate is green."}', 'A sketch of the gate.', 'green gate'],
    },
  ]);
});

test('it leaves out an event whose words were forgotten', async () => {
  const ctx = await setupTest();

  await ctx.writeNote('gate', { payload: { text: 'The gate is green.' } });
  await ctx.writeNote('path', { payload: { text: 'The path is wet.' } });
  await ctx.forgetNote('gate');

  const events = await ctx.readOpenedLog();

  const notes = events.filter((event) => event.kind === 'garden.noted');

  expect(notes).toStrictEqual([{ kind: 'garden.noted', texts: ['{"text":"The path is wet."}'] }]);
});

test('it reads a log that is longer than one page to its end', async () => {
  const ctx = await setupTest();

  await ctx.writeNotes(501);

  const events = await ctx.readOpenedLog();

  expect({ count: events.length, last: events.at(-1)?.texts }).toStrictEqual({
    count: 501,
    last: ['{"index":500}'],
  });
});

test('it throws on a payload that does not open', async () => {
  const ctx = await setupTest();
  const noted = await ctx.writeNote('gate', { payload: { text: 'The gate is green.' } });

  await seedDamagedPayload(ctx.store, noted.eventID);

  await expect(ctx.readOpenedLog()).rejects.toThrow('does not open');
});
