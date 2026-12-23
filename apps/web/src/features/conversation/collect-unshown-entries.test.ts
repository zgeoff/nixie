import { expect, test } from 'bun:test';
import type { UnsentEntry } from '../../system/unsent/types.ts';
import { collectUnshownEntries } from './collect-unshown-entries.ts';
import { buildMockMessage } from './test-utils/build-mock-message.ts';
import { buildMockUnsentEntry } from './test-utils/build-mock-unsent-entry.ts';

test('it keeps a posted message until the conversation shows it under its ID', () => {
  const entry = buildMockUnsentEntry('press-1', { state: 'sent', value: { messageID: 'msg-1' } });
  const shown = { hasEarlier: false, youID: 'actor-owner', shownSince: new Map() };

  expect([
    collectUnshownEntries([entry], { ...shown, messages: [] }),
    collectUnshownEntries([entry], { ...shown, messages: [buildMockMessage()] }),
  ]).toStrictEqual([[entry], []]);
});

test('it lets one new message of yours stand for one of two entries with its words', () => {
  const first = buildMockUnsentEntry('press-1');
  const second = buildMockUnsentEntry('press-2');

  const shownSince = new Map([
    ['press-1', 0],
    ['press-2', 0],
  ]);

  expect(
    collectUnshownEntries([first, second], {
      messages: [buildMockMessage()],
      hasEarlier: false,
      youID: 'actor-owner',
      shownSince,
    }),
  ).toStrictEqual([second]);
});

test('it never lets the message of one posted entry stand for another', () => {
  const next = buildMockUnsentEntry('press-2');

  const shownSince = new Map([['press-2', 0]]);

  const posted = buildMockUnsentEntry('press-1', { state: 'sent', value: { messageID: 'msg-1' } });

  expect(
    collectUnshownEntries([next, posted], {
      messages: [buildMockMessage()],
      hasEarlier: false,
      youID: 'actor-owner',
      shownSince,
    }),
  ).toStrictEqual([next]);
});

test.each<{
  readonly name: string;
  readonly state: UnsentEntry['state'];
  readonly since: ReadonlyMap<string, number>;
  readonly youID: string;
}>([
  {
    name: 'the message showed before it',
    state: 'sending',
    since: new Map([['press-1', 1_800_000_000_000]]),
    youID: 'actor-owner',
  },
  {
    name: 'nothing tells when it was first shown',
    state: 'sending',
    since: new Map(),
    youID: 'actor-owner',
  },
  {
    name: 'the message is from another actor',
    state: 'sending',
    since: new Map([['press-1', 0]]),
    youID: 'actor-other',
  },
  {
    name: 'nixie refused it',
    state: 'refused',
    since: new Map([['press-1', 0]]),
    youID: 'actor-owner',
  },
])('it keeps an entry with the words of a message when $name', (row) => {
  const entry = buildMockUnsentEntry('press-1', { state: row.state });

  expect(
    collectUnshownEntries([entry], {
      messages: [buildMockMessage()],
      hasEarlier: false,
      youID: row.youID,
      shownSince: row.since,
    }),
  ).toStrictEqual([entry]);
});

test('it leaves out a posted message when the page has only read newer ones than it was shown with', () => {
  const entry = buildMockUnsentEntry('press-1', { state: 'sent', value: { messageID: 'msg-0' } });

  expect(
    collectUnshownEntries([entry], {
      messages: [buildMockMessage()],
      hasEarlier: true,
      youID: 'actor-owner',
      shownSince: new Map([['press-1', 1_700_000_000_000]]),
    }),
  ).toStrictEqual([]);
});
