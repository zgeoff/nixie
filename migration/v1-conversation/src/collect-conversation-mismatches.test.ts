import { expect, test } from 'bun:test';
import { collectConversationMismatches } from './collect-conversation-mismatches.ts';

test('it finds nothing when each message and the context read back as planned', () => {
  expect(
    collectConversationMismatches(
      {
        contextID: 'conversation',
        sessionEventIDs: ['e-summary'],
        messages: [
          {
            messageID: 'e-1',
            atMs: 100,
            actorID: 'owner-1',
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
              copiedFrom: ['e-1'],
              contextID: 'conversation',
            },
          ],
        ]),
        contextCopies: ['e-summary'],
      },
    ),
  ).toStrictEqual([]);
});

test('it names a missing message, a changed text and a context that lost a link', () => {
  expect(
    collectConversationMismatches(
      {
        contextID: 'conversation',
        sessionEventIDs: ['e-summary', 'e-transcript'],
        messages: [
          {
            messageID: 'e-1',
            atMs: 100,
            actorID: 'owner-1',
            content: { kind: 'present', text: 'Water the ferns.' },
            copiedFrom: ['e-1'],
          },
          {
            messageID: 'e-2',
            atMs: 200,
            actorID: 'owner-1',
            content: { kind: 'erased', erasedAtMs: 250 },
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
              copiedFrom: ['e-1'],
              contextID: 'conversation',
            },
          ],
        ]),
        contextCopies: ['e-summary'],
      },
    ),
  ).toStrictEqual([
    {
      what: 'conversation message e-1',
      detail: 'reads back other than the v1 record it was imported from',
    },
    { what: 'conversation message e-2', detail: 'missing from the staged store' },
    {
      what: 'conversation context conversation',
      detail: 'links 1 session records where v1 held 2',
    },
  ]);
});
