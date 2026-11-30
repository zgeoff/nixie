import { z } from 'zod';

export interface RuleContextEntry {
  readonly name: string;

  // how a rendered rule names the context, such as "a task"
  readonly label: string;
}

const coreRuleContexts: readonly RuleContextEntry[] = [
  { name: 'conversation', label: 'a conversation' },
  { name: 'task', label: 'a task' },
];

let added: readonly RuleContextEntry[] = [];

// The contexts a rule names. The server sets the ones that features add at the start of each server,
// before any part starts, and one stays listed while its feature is off, so a rules file that names
// it still parses.
export const ruleContexts = {
  set: (next: readonly RuleContextEntry[]): void => {
    added = next;
  },
  list: (): readonly string[] => [...coreRuleContexts, ...added].map((entry) => entry.name),
  has: (name: string): boolean =>
    [...coreRuleContexts, ...added].some((entry) => entry.name === name),
  getLabel: (name: string): string =>
    [...coreRuleContexts, ...added].find((entry) => entry.name === name)?.label ?? name,
};

// A context that a list holds when a rule is read. The JSON schema of a rules file lists them.
export const ruleContextSchema = z
  .string()
  .refine((name) => ruleContexts.has(name), { message: 'no such rule context' });

// The context a rules file wrote before a definition's task run matched `task`. The parser reads it
// as `task`.
export const legacyRuleContext = 'job';
