const coreDecisionContexts: ReadonlySet<string> = new Set(['conversation', 'task']);

let added: readonly string[] = [];

// The contexts that a stored policy decision names. The server sets the ones that features add at
// the start of each server, before any part starts, and one stays listed while its feature is off,
// so a stored decision of it still parses.
export const decisionContexts = {
  set: (next: readonly string[]): void => {
    added = next;
  },
  has: (name: string): boolean => coreDecisionContexts.has(name) || added.includes(name),
};
