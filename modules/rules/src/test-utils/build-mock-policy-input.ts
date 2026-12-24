import type { Actor, PolicyInput } from '@heynixie/kernel';
import type { QuestionID, SendID } from '@heynixie/kernel/test-utils';
import { toTagged } from '@zgeoff/std';

export function buildMockPolicyInput(overrides: Partial<PolicyInput> = {}): PolicyInput {
  return {
    check: { kind: 'new' },
    actor: { id: 'assistant', label: 'the assistant' },
    operation: 'notebook.write',
    input: { title: 'groceries' },
    inputDigest: 'digest-1',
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
    ...overrides,
  };
}

export function buildMockAnswerCheck(
  answeredBy: Actor,
): Extract<PolicyInput['check'], { kind: 'answer' }> {
  return {
    kind: 'answer',
    questionID: toTagged<QuestionID>('question-1'),
    answeredBy,
    presence: null,
    cause: [],
    atMs: Date.UTC(2031, 2, 3),
    answeredSeq: 9,
  };
}

export function buildMockAttemptCheck(answeredSeq: number | null): PolicyInput['check'] {
  return { kind: 'attempt', sendID: toTagged<SendID>('send-1'), attempt: 1, answeredSeq };
}
