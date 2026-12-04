import type { Log, WriteTransaction } from '@heynixie/log/records';

// The name of each group that a rule lists, by the short ID that the rule stores
export type RuleGroupNames = ReadonlyMap<string, string>;

export type RuleGroupNameReader = (
  db: Log['writer']['db'] | WriteTransaction,
) => Promise<RuleGroupNames>;

const noNames: RuleGroupNames = new Map();

let reader: RuleGroupNameReader | null = null;

// The server sets the reader at the start of each server, before any part starts. Where no feature
// holds groups it sets none, and every rule shows a group by its short ID.
export const ruleGroupNames = {
  set: (next: RuleGroupNameReader | null): void => {
    reader = next;
  },
  read: (db: Log['writer']['db'] | WriteTransaction): Promise<RuleGroupNames> =>
    reader === null ? Promise.resolve(noNames) : reader(db),
};
