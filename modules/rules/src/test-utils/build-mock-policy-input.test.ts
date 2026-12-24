import { expect, test } from 'bun:test';
import type { QuestionID } from '@heynixie/kernel';
import type { SendID } from '@heynixie/kernel/test-utils';
import { toTagged } from '@zgeoff/std';
import {
  buildMockAnswerCheck,
  buildMockAttemptCheck,
  buildMockPolicyInput,
} from './build-mock-policy-input.ts';

test('#buildMockPolicyInput builds a new note write by the assistant, with overrides on top', () => {
  expect(buildMockPolicyInput({ inputDigest: 'digest-2' })).toStrictEqual({
    check: { kind: 'new' },
    actor: { id: 'assistant', label: 'the assistant' },
    operation: 'notebook.write',
    input: { title: 'groceries' },
    inputDigest: 'digest-2',
    contentArgs: null,
    impact: {
      changesData: true,
      undoable: true,
      destinations: [],
      contacts: [],
      widensAccess: false,
    },
    effects: ['notebook.write'],
    cause: [{ type: 'agent.thread', id: 'main' }],
    presence: null,
    atMs: Date.UTC(2031, 2, 3),
  });
});

test('#buildMockAnswerCheck builds an answer by the given actor', () => {
  expect(buildMockAnswerCheck({ id: 'owner', label: 'you' })).toStrictEqual({
    kind: 'answer',
    questionID: toTagged<QuestionID>('question-1'),
    answeredBy: { id: 'owner', label: 'you' },
    presence: null,
    cause: [],
    atMs: Date.UTC(2031, 2, 3),
  });
});

test('#buildMockAttemptCheck builds a first attempt with the given answer time', () => {
  expect(buildMockAttemptCheck(5)).toStrictEqual({
    kind: 'attempt',
    sendID: toTagged<SendID>('send-1'),
    attempt: 1,
    answeredAtMs: 5,
  });
});
