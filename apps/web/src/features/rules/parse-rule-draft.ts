import type { RuleBody } from './types.ts';

export type ParsedDraft =
  | { readonly kind: 'parsed'; readonly body: RuleBody }
  | { readonly kind: 'invalid'; readonly message: string };

// The owner's draft of a rule, written as JSON. The page checks only that it is an object with a
// name and a ruling; the rules check every other field when the draft is tested or saved.
export function parseRuleDraft(text: string): ParsedDraft {
  let value: unknown;

  try {
    value = JSON.parse(text);
  } catch {
    return { kind: 'invalid', message: 'The draft is not valid JSON.' };
  }

  if (!isRuleBody(value)) {
    return {
      kind: 'invalid',
      message: 'The draft needs a name and a ruling of allow, ask or deny.',
    };
  }

  return { kind: 'parsed', body: value };
}

const rulings: ReadonlySet<unknown> = new Set(['allow', 'ask', 'deny']);

function isRuleBody(value: unknown): value is RuleBody {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    'name' in value &&
    typeof value.name === 'string' &&
    'ruling' in value &&
    rulings.has(value.ruling)
  );
}
