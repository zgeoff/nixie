import { buildURLForms } from './build-url-forms.ts';
import { makeRuleScanner } from './make-rule-scanner.ts';
import type { RuleScanner } from './make-rule-scanner.ts';
import { publicFilter, publicRules } from './public-rules.generated.ts';
import type { SecretMatch } from './types.ts';

let publicScanner: RuleScanner | null = null;

// Finds the first public rule that a key or token in the text matches. An address carries a key in
// its path or its query, as given or percent-encoded.
export function findSecret(text: string): SecretMatch | null {
  publicScanner ??= makeRuleScanner(publicRules, publicFilter);

  return publicScanner(buildURLForms(text));
}
