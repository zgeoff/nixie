import type { OrdinaryOptions } from '../ordinary/types.ts';

// Ordinary threads with one agent, the shed agent, which owns no trigger and takes no file.
export function buildTestOrdinary(overrides: Partial<OrdinaryOptions> = {}): OrdinaryOptions {
  return {
    isUser: (id) => id === 'owner',
    initialAgentID: 'shed-agent',
    readAgentID: () => Promise.resolve('shed-agent'),
    readAgentName: () => Promise.resolve('Forest'),
    resolveAgent: () => Promise.resolve({ agentID: 'shed-agent' }),
    scrubText: (text) => text,
    giveWithoutRecipients: () => Promise.resolve(null),
    stopMembershipTriggers: () => Promise.resolve([]),
    readMembershipTriggers: () => Promise.resolve([]),
    ...overrides,
  };
}
