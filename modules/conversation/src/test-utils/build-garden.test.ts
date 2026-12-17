import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { conversation } from '../conversation.ts';
import { buildGarden } from './build-garden.ts';
import { pickDoneValue } from './pick-done-value.ts';
import { pickReceipt } from './pick-receipt.ts';
import { readLogEvents } from './read-log-events.ts';

async function setupTest() {
  const inbox = conversation();

  const testHost = await startTestHost({
    features: [inbox.feature, buildGarden(inbox.deliverFrom('garden-bot'))],
    startMs: 1_800_000_000_000,
  });

  return {
    owner: testHost.capability(),
    readFeatureEvents: async () => {
      const events = await readLogEvents(testHost.store);

      return events.filter((event) => !event.kind.startsWith('kernel.'));
    },
  };
}

test('it notes a reading and delivers its text, copying the note, in one transaction', async () => {
  const ctx = await setupTest();

  const sent = await ctx.owner.act('garden.send', {
    key: 'probe/7',
    text: 'Soil is dry in bed 3',
    noteID: 'n-1',
    failAfter: false,
  });

  const events = await ctx.readFeatureEvents();

  const receipt = pickReceipt(pickDoneValue(sent));

  expect({
    sent,
    events: events.map((event) => [event.kind, event.subject, event.references]),
  }).toStrictEqual({
    sent: {
      kind: 'done',
      actionID: expect.any(String),
      sources: [
        { type: 'garden.note', id: 'n-1' },
        { type: 'conversation.message', id: receipt },
      ],
      value: { kind: 'accepted', receipt },
    },
    events: [
      ['garden.noted', { type: 'garden.note', id: 'n-1' }, []],
      [
        'conversation.received',
        { type: 'conversation.message', id: receipt },
        [{ role: 'copies', target: { type: 'garden.note', id: 'n-1' } }],
      ],
    ],
  });
});

test('it fails the send and keeps nothing when asked to fail after delivery', async () => {
  const ctx = await setupTest();

  const sent = await ctx.owner.act('garden.send', {
    key: 'probe/8',
    text: 'Shed door open',
    noteID: 'n-2',
    failAfter: true,
  });

  const events = await ctx.readFeatureEvents();

  expect({ sent, events }).toStrictEqual({
    sent: { kind: 'failed', actionID: expect.any(String), reason: expect.any(String) },
    events: [],
  });
});
