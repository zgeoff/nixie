import { expect, test } from 'bun:test';
import { decisionContexts } from '@heynixie/log/records';
import { ruleContexts } from '@heynixie/policy/rules';
import { sandboxKinds } from '@heynixie/sandbox';
import { clearCodingVocabulary, fillCodingVocabulary } from './fill-coding-vocabulary';

function setupTest() {
  clearCodingVocabulary();

  return {
    readVocabulary: () => ({
      ruleContext: ruleContexts.has('coding'),
      ruleLabel: ruleContexts.getLabel('coding'),
      decisionContext: decisionContexts.has('coding'),
      sandboxKind: sandboxKinds.has('coding'),
    }),
  };
}

test('#fillCodingVocabulary lists the coding context of a rule and of a decision, and the coding kind of sandbox', () => {
  const ctx = setupTest();

  fillCodingVocabulary();

  expect(ctx.readVocabulary()).toStrictEqual({
    ruleContext: true,
    ruleLabel: 'a coding session',
    decisionContext: true,
    sandboxKind: true,
  });
});

test('#clearCodingVocabulary leaves the core lists with no coding entry', () => {
  const ctx = setupTest();

  expect(ctx.readVocabulary()).toStrictEqual({
    ruleContext: false,
    ruleLabel: 'coding',
    decisionContext: false,
    sandboxKind: false,
  });
});

test('#fillCodingVocabulary lets a coding sandbox hold grants beside its allowed egress', () => {
  setupTest();
  fillCodingVocabulary();

  expect(sandboxKinds.get('coding')).toStrictEqual({
    egress: 'allow',
    hasModelGrant: true,
    toolRoute: true,
    hasExtraGrants: true,
  });
});
