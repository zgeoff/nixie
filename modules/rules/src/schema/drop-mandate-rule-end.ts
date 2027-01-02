import type { EventMigration } from '@heynixie/kernel';
import { MANDATE_RULE_WRITTEN_KIND } from '../mandate/constants.ts';

export const dropMandateRuleEnd: EventMigration = {
  name: 'drop-mandate-rule-end',
  kinds: [MANDATE_RULE_WRITTEN_KIND],
  up: (event) => {
    const { expiresAtMs: _, ...clear } = event.clear;

    return { clear, payload: event.payload };
  },
};
