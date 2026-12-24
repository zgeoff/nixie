import type { Question } from '../questions/types.ts';

// An open question as kernel.questions answers it: a held action that a rule asked the owner about.
export function buildMockQuestion(overrides: Partial<Question> = {}): Question {
  return {
    id: 'question-1',
    shortID: 'q1',
    actionID: 'action-1',
    operation: 'garden.water',
    actorID: 'actor-assistant',
    cause: [],
    reason: {
      kind: 'ruling',
      reason: { text: 'watering waits for the owner', credits: [] },
      sendID: null,
    },
    choices: [
      { choice: 'approve', label: 'Water' },
      { choice: 'reject', label: 'Reject' },
    ],
    description: {
      kind: 'drawn',
      value: { sentence: 'Water the tomato bed', fields: [{ label: 'Bed', value: 'Tomatoes' }] },
      version: 'version-1',
    },
    raisedAtMs: 1_800_000_000_000,
    askedAtMs: 1_800_000_000_000,
    expiry: null,
    laterUntilMs: null,
    state: { kind: 'open' },
    ...overrides,
  };
}
