import { expect, test } from 'bun:test';
import { collectConversationMismatches } from './collect-conversation-mismatches.ts';

test('it finds nothing when each message and the thread read back as planned', () => {
  expect(
    collectConversationMismatches(
      {
        threadID: 'conversation',
        sessionEventIDs: ['e-summary'],
        damaged: [],
        unseen: [],
        unseenAttachments: 0,
        messages: [
          {
            messageID: 'e-1',
            atMs: 100,
            actorID: 'owner-1',
            from: 'user',
            content: { kind: 'present', text: 'Water the ferns.' },
            copiedFrom: ['e-1'],
          },
        ],
      },
      {
        messages: new Map([
          [
            'e-1',
            {
              forgotten: false,
              text: 'Water the ferns.',
              from: 'user',
              hasShortID: true,
              copiedFrom: ['e-1'],
              threadID: 'conversation',
              isTaken: true,
            },
          ],
        ]),
        sessionCopies: ['e-summary'],
        unreadable: [],
      },
    ),
  ).toStrictEqual([]);
});

test('it reports each event that the threads feature can not read', () => {
  const detail = 'event e-1: threads.said has no usable value.text';

  expect(
    collectConversationMismatches(
      {
        threadID: null,
        sessionEventIDs: [],
        damaged: [],
        unseen: [],
        unseenAttachments: 0,
        messages: [],
      },
      { messages: new Map(), sessionCopies: null, unreadable: [detail] },
    ),
  ).toStrictEqual([{ what: 'conversation event', detail }]);
});

test('it names a missing message, a changed text and a thread that lost a link', () => {
  expect(
    collectConversationMismatches(
      {
        threadID: 'conversation',
        sessionEventIDs: ['e-summary', 'e-transcript'],
        damaged: [],
        unseen: [],
        unseenAttachments: 0,
        messages: [
          {
            messageID: 'e-1',
            atMs: 100,
            actorID: 'owner-1',
            from: 'user',
            content: { kind: 'present', text: 'Water the ferns.' },
            copiedFrom: ['e-1'],
          },
          {
            messageID: 'e-2',
            atMs: 200,
            actorID: 'owner-1',
            from: 'user',
            content: { kind: 'erased', erasedAtMs: 250, keyGone: 'forgotten' },
            copiedFrom: ['e-2'],
          },
        ],
      },
      {
        messages: new Map([
          [
            'e-1',
            {
              forgotten: false,
              text: 'Water the cacti.',
              from: 'user',
              hasShortID: true,
              copiedFrom: ['e-1'],
              threadID: 'conversation',
              isTaken: true,
            },
          ],
        ]),
        sessionCopies: ['e-summary'],
        unreadable: [],
      },
    ),
  ).toStrictEqual([
    {
      what: 'conversation message e-1',
      detail: 'reads back other than the v1 record it was imported from',
    },
    { what: 'conversation message e-2', detail: 'missing from the staged store' },
    {
      what: 'thread conversation',
      detail: 'links 1 session records where v1 held 2',
    },
  ]);
});

test('it names a message the first start would answer again, and a thread that was never opened', () => {
  expect(
    collectConversationMismatches(
      {
        threadID: 'conversation',
        sessionEventIDs: [],
        damaged: [],
        unseen: [],
        unseenAttachments: 0,
        messages: [
          {
            messageID: 'e-1',
            atMs: 100,
            actorID: 'owner-1',
            from: 'user',
            content: { kind: 'present', text: 'Water the ferns.' },
            copiedFrom: ['e-1'],
          },
        ],
      },
      {
        messages: new Map([
          [
            'e-1',
            {
              forgotten: false,
              text: 'Water the ferns.',
              from: 'user',
              hasShortID: true,
              copiedFrom: ['e-1'],
              threadID: 'conversation',
              isTaken: false,
            },
          ],
        ]),
        sessionCopies: null,
        unreadable: [],
      },
    ),
  ).toStrictEqual([
    {
      what: 'conversation message e-1',
      detail: 'reads back other than the v1 record it was imported from',
    },
    { what: 'thread conversation', detail: 'missing from the staged store' },
  ]);
});
