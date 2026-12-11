import { expect, test } from 'bun:test';
import { buildRuleEntry } from '../test-utils/build-rule-entry';
import { pickLegacyRuleIDs } from './pick-legacy-rule-ids';

test('#pickLegacyRuleIDs lists each allow rule with no destinations that covers more than reading', () => {
  const rules = [
    buildRuleEntry('allow-sends', { outcome: 'allow', effects: ['send'] }),
    buildRuleEntry('allow-anything-for-tool', { outcome: 'allow', tools: ['mail.send'] }),
    buildRuleEntry('allow-reads', { outcome: 'allow', effects: ['read', 'fetch'] }),
    buildRuleEntry('allow-named', { outcome: 'allow', effects: ['send'], destinations: ['*'] }),
    buildRuleEntry('ask-sends', { outcome: 'ask', effects: ['send'] }),
    buildRuleEntry('place-act', { outcome: 'allow', effects: ['write'] }),
  ];

  expect(pickLegacyRuleIDs(rules)).toStrictEqual(['allow-anything-for-tool', 'allow-sends']);
});

test('#pickLegacyRuleIDs lists nothing for rules that all name their destinations', () => {
  const rules = [
    buildRuleEntry('allow-sends', {
      outcome: 'allow',
      effects: ['send'],
      destinations: ['@known'],
    }),
  ];

  expect(pickLegacyRuleIDs(rules)).toStrictEqual([]);
});
