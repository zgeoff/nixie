import type { MomentSummary } from '../types.ts';

// A moment as moments.find lists it, kept by the conversation.
export function buildMockMomentSummary(overrides: Partial<MomentSummary> = {}): MomentSummary {
  return {
    momentID: 'moment-1',
    title: 'How the garden gets watered',
    version: 1,
    state: 'active',
    keptAtMs: Date.UTC(2026, 9, 1, 9),
    threadID: 'conversation',
    editedAtMs: null,
    reflectionCount: 0,
    agentID: 'agent-1',
    isSystem: false,
    ...overrides,
  };
}
