import { expect, test } from 'bun:test';
import { seedDamagedPayload } from '@heynixie/events/test-utils';
import type { NewEvent } from '../core-tier/types.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from './start-test-host.ts';

async function setupTest() {
  const kit = defineFeature()({
    name: 'garden',
    subjects: { note: { shortIDPrefix: 'nte', forget: 'plain' } },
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
        tx.append({
          kind: 'garden.noted',
          subject: { type: 'garden.note', id },
          copies: [],
          payload: {},
          ...parts,
        }),
      ),
    writeNotes: (count: number) =>
      testHost.write(garden, async (tx) => {
        for (let index = 0; index < count; index += 1) {
          await tx.append({
            kind: 'garden.noted',
            subject: { type: 'garden.note', id: `note-${index}` },
            copies: [],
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
      envelope: expect.objectContaining({ eventID: noted.eventID, kind: 'garden.noted' }),
      texts: ['{"text":"The gate is green."}', 'A sketch of the gate.', 'green gate'],
    },
  ]);
});

test('it lists a forgotten event with no texts', async () => {
  const ctx = await setupTest();

  await ctx.writeNote('gate', { payload: { text: 'The gate is green.' } });
  await ctx.writeNote('path', { payload: { text: 'The path is wet.' } });
  await ctx.forgetNote('gate');

  const events = await ctx.readOpenedLog();

  const read = events.map((event) => [event.envelope.kind, event.texts]);

  expect(read).toStrictEqual([
    ['garden.noted', []],
    ['garden.noted', ['{"text":"The path is wet."}']],
    ['events.erased', ['{}']],
  ]);
});

test('it reads a log that is longer than one page to its end', async () => {
  const ctx = await setupTest();

  await ctx.writeNotes(501);

  const events = await ctx.readOpenedLog();

  const read = events.map((event) => [event.envelope.subject.id, event.texts]);

  expect(read).toStrictEqual(
    Array.from({ length: 501 }, (_, index) => [`note-${index}`, [`{"index":${index}}`]]),
  );
});

test('it throws on a payload that does not open', async () => {
  const ctx = await setupTest();
  const noted = await ctx.writeNote('gate', { payload: { text: 'The gate is green.' } });

  await seedDamagedPayload(ctx.store, noted.eventID);

  await expect(ctx.readOpenedLog()).rejects.toThrow('does not open');
});
