import { decisionContexts } from '@heynixie/log/records';
import { ruleContexts } from '@heynixie/policy/rules';
import { sandboxKinds } from '@heynixie/sandbox';

// Lists the context of a rule and of a policy decision, and the kind of sandbox, that a coding
// session adds to the core lists. A deployment with coding off lists them too: a stored decision, a
// rules file or a sandbox spec that names one must still parse.
export function fillCodingVocabulary(): void {
  ruleContexts.set([{ name: 'coding', label: 'a coding session' }]);
  decisionContexts.set(['coding']);

  sandboxKinds.set({
    coding: { egress: 'allow', hasModelGrant: true, toolRoute: true, hasExtraGrants: true },
  });
}

export function clearCodingVocabulary(): void {
  ruleContexts.set([]);
  decisionContexts.set([]);
  sandboxKinds.set({});
}
