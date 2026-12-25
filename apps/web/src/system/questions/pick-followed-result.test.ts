import { expect, test } from 'bun:test';
import { buildMockActionRecord } from '../test-utils/build-mock-action-record.ts';
import type { FollowedReads } from './pick-followed-result.ts';
import { pickFollowedResult } from './pick-followed-result.ts';

test.each<{ name: string; reads: FollowedReads; expected: ReturnType<typeof pickFollowedResult> }>([
  {
    name: 'what the answer said until a read loads',
    reads: {
      first: { kind: 'sending', actionID: 'action-1', sendID: 'send-1' },
      result: undefined,
      isResultOld: false,
      record: undefined,
    },
    expected: { kind: 'sending', actionID: 'action-1', sendID: 'send-1' },
  },
  {
    name: 'nothing for an action that sent nothing',
    reads: {
      first: null,
      result: { kind: 'done', actionID: 'action-1', value: null },
      isResultOld: false,
      record: buildMockActionRecord({ result: 'done', sends: [] }),
    },
    expected: null,
  },
  {
    name: 'the answer of the service, once the action keeps it',
    reads: {
      first: { kind: 'sending', actionID: 'action-1', sendID: 'send-1' },
      result: { kind: 'refused', actionID: 'action-1', refusal: null, sentence: 'No such seed.' },
      isResultOld: false,
      record: buildMockActionRecord({
        result: 'refused',
        sends: [{ sendID: 'send-1', outcome: 'done', sources: [] }],
      }),
    },
    expected: { kind: 'refused', actionID: 'action-1', refusal: null, sentence: 'No such seed.' },
  },
  {
    name: 'a send as under way again, once you have it tried again after an unknown end',
    reads: {
      first: { kind: 'sending', actionID: 'action-1', sendID: 'send-1' },
      result: {
        kind: 'sent',
        actionID: 'action-1',
        outcome: { kind: 'unknown', attempts: 2 },
      },
      isResultOld: false,
      record: buildMockActionRecord({
        result: 'sent',
        sends: [{ sendID: 'send-1', outcome: 'pending', state: 'attempting', sources: [] }],
      }),
    },
    expected: { kind: 'sending', actionID: 'action-1', sendID: 'send-1' },
  },
  {
    name: 'a private send under way as the answer said it',
    reads: {
      first: { kind: 'sending', actionID: 'action-1', sendID: 'send-1' },
      result: {
        kind: 'failed',
        actionID: 'action-1',
        reason: 'only the asker may read it',
        isPrivate: true,
      },
      isResultOld: false,
      record: buildMockActionRecord({
        result: 'sending',
        sends: [{ sendID: 'send-1', outcome: 'pending', state: 'queued', sources: [] }],
      }),
    },
    expected: { kind: 'sending', actionID: 'action-1', sendID: 'send-1' },
  },
  {
    name: 'a private send that went through as sent',
    reads: {
      first: { kind: 'sending', actionID: 'action-1', sendID: 'send-1' },
      result: {
        kind: 'failed',
        actionID: 'action-1',
        reason: 'only the asker may read it',
        isPrivate: true,
      },
      isResultOld: false,
      record: buildMockActionRecord({
        result: 'sent',
        sends: [{ sendID: 'send-1', outcome: 'done', sources: [] }],
      }),
    },
    expected: {
      kind: 'sent',
      actionID: 'action-1',
      outcome: { kind: 'done', sent: null, confirmedBy: null },
    },
  },
  {
    name: 'a private action whose answer nixie kept as done',
    reads: {
      first: { kind: 'sending', actionID: 'action-1', sendID: 'send-1' },
      result: {
        kind: 'failed',
        actionID: 'action-1',
        reason: 'only the asker may read it',
        isPrivate: true,
      },
      isResultOld: false,
      record: buildMockActionRecord({
        result: 'done',
        sends: [{ sendID: 'send-1', outcome: 'done', sources: [] }],
      }),
    },
    expected: { kind: 'done', actionID: 'action-1', value: null },
  },
  {
    name: 'a private refusal with no words',
    reads: {
      first: { kind: 'sending', actionID: 'action-1', sendID: 'send-1' },
      result: {
        kind: 'failed',
        actionID: 'action-1',
        reason: 'only the asker may read it',
        isPrivate: true,
      },
      isResultOld: false,
      record: buildMockActionRecord({
        result: 'refused',
        sends: [{ sendID: 'send-1', outcome: 'done', sources: [] }],
      }),
    },
    expected: { kind: 'refused', actionID: 'action-1', refusal: null },
  },
  {
    name: 'a private failure that may have gone, with no reason',
    reads: {
      first: { kind: 'sending', actionID: 'action-1', sendID: 'send-1' },
      result: {
        kind: 'failed',
        actionID: 'action-1',
        reason: 'only the asker may read it',
        isPrivate: true,
      },
      isResultOld: false,
      record: buildMockActionRecord({
        result: 'sent',
        sends: [{ sendID: 'send-1', outcome: 'failed', mayHaveGone: true, sources: [] }],
      }),
    },
    expected: {
      kind: 'sent',
      actionID: 'action-1',
      outcome: { kind: 'failed', reason: 'The reason is private', mayHaveGone: true },
    },
  },
  {
    name: 'a private failure without its reason, also when nixie hands the reason over',
    reads: {
      first: { kind: 'sending', actionID: 'action-1', sendID: 'send-1' },
      result: {
        kind: 'sent',
        actionID: 'action-1',
        outcome: { kind: 'failed', reason: 'the shop refused the gift note' },
        isPrivate: true,
      },
      isResultOld: false,
      record: undefined,
    },
    expected: {
      kind: 'sent',
      actionID: 'action-1',
      outcome: { kind: 'failed', reason: 'The reason is private' },
      isPrivate: true,
    },
  },
  {
    name: 'a private refusal without its words, also when nixie hands them over',
    reads: {
      first: { kind: 'sending', actionID: 'action-1', sendID: 'send-1' },
      result: {
        kind: 'refused',
        actionID: 'action-1',
        refusal: { message: 'no gift notes' },
        sentence: 'The shop takes no gift notes.',
        isPrivate: true,
      },
      isResultOld: false,
      record: undefined,
    },
    expected: { kind: 'refused', actionID: 'action-1', refusal: null },
  },
  {
    name: 'a failure without the reason of the answer, once forgotten, when no record loads',
    reads: {
      first: {
        kind: 'sent',
        actionID: 'action-1',
        outcome: { kind: 'failed', reason: 'the seed shop has no beans' },
      },
      result: {
        kind: 'failed',
        actionID: 'action-1',
        reason: 'the record of this action was forgotten',
      },
      isResultOld: false,
      record: undefined,
    },
    expected: {
      kind: 'sent',
      actionID: 'action-1',
      outcome: { kind: 'failed', reason: 'the record of this action was forgotten' },
    },
  },
  {
    name: 'the end from the record when the result did not load again',
    reads: {
      first: { kind: 'sending', actionID: 'action-1', sendID: 'send-1' },
      result: { kind: 'sent', actionID: 'action-1', outcome: { kind: 'unknown', attempts: 1 } },
      isResultOld: true,
      record: buildMockActionRecord({
        result: 'sent',
        sends: [{ sendID: 'send-1', outcome: 'done', sources: [] }],
      }),
    },
    expected: {
      kind: 'sent',
      actionID: 'action-1',
      outcome: { kind: 'done', sent: null, confirmedBy: null },
    },
  },
  {
    name: 'the last result when neither it nor the record loads',
    reads: {
      first: { kind: 'sending', actionID: 'action-1', sendID: 'send-1' },
      result: { kind: 'sent', actionID: 'action-1', outcome: { kind: 'unknown', attempts: 1 } },
      isResultOld: true,
      record: undefined,
    },
    expected: {
      kind: 'sent',
      actionID: 'action-1',
      outcome: { kind: 'unknown', attempts: 1 },
    },
  },
  {
    name: 'a private send with an unknown end as unknown',
    reads: {
      first: { kind: 'sending', actionID: 'action-1', sendID: 'send-1' },
      result: {
        kind: 'failed',
        actionID: 'action-1',
        reason: 'only the asker may read it',
        isPrivate: true,
      },
      isResultOld: false,
      record: buildMockActionRecord({
        result: 'sent',
        sends: [{ sendID: 'send-1', outcome: 'unknown', sources: [] }],
      }),
    },
    expected: {
      kind: 'sent',
      actionID: 'action-1',
      outcome: { kind: 'unknown', attempts: 0 },
    },
  },
  {
    name: 'a send dropped by a forget as dropped',
    reads: {
      first: { kind: 'sending', actionID: 'action-1', sendID: 'send-1' },
      result: {
        kind: 'failed',
        actionID: 'action-1',
        reason: 'the record of this action was forgotten',
      },
      isResultOld: false,
      record: buildMockActionRecord({
        result: 'sent',
        sends: [{ sendID: 'send-1', outcome: 'abandoned', sources: [] }],
      }),
    },
    expected: {
      kind: 'sent',
      actionID: 'action-1',
      outcome: { kind: 'abandoned', by: 'owner' },
    },
  },
  {
    name: 'a send that failed before a forget as failed, with why the reason is gone',
    reads: {
      first: { kind: 'sending', actionID: 'action-1', sendID: 'send-1' },
      result: {
        kind: 'failed',
        actionID: 'action-1',
        reason: 'the record of this action was forgotten',
      },
      isResultOld: false,
      record: buildMockActionRecord({
        result: 'sent',
        sends: [{ sendID: 'send-1', outcome: 'failed', sources: [] }],
      }),
    },
    expected: {
      kind: 'sent',
      actionID: 'action-1',
      outcome: { kind: 'failed', reason: 'the record of this action was forgotten' },
    },
  },
])('it gives $name', (row) => {
  expect(pickFollowedResult(row.reads)).toStrictEqual(row.expected);
});
