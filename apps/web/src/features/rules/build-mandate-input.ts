import { parseLocalTime } from '../../system/questions/parse-local-time.ts';
import { buildRuleBody } from './rule-form/build-rule-body.ts';
import type { RuleDraft, RuleInput } from './rule-form/types.ts';
import type { MandateInput } from './types.ts';

export interface MandateDraft {
  readonly title: string;

  // as a date and time picker holds it, or empty for the next midnight
  readonly ends: string;
  readonly rules: readonly RuleDraft[];
}

export type BuiltMandate =
  | { readonly kind: 'built'; readonly input: MandateInput }
  | { readonly kind: 'invalid'; readonly message: string };

// The mandate that the form says. Its rules always allow, and take their name and end from nixie.
export function buildMandateInput(
  draft: MandateDraft,
  zone: string,
  bareType: string | null,
): BuiltMandate {
  if (draft.title.trim() === '') {
    return { kind: 'invalid', message: 'Give the mandate a title.' };
  }

  const until = draft.ends === '' ? null : parseLocalTime(draft.ends, zone);

  if (draft.ends !== '' && until === null) {
    return { kind: 'invalid', message: 'Pick a date and a time for the end.' };
  }

  const rules: MandateInput['rules'][number][] = [];

  for (const [index, rule] of draft.rules.entries()) {
    const whole = { ...rule, name: 'mandate rule', ruling: 'allow' as const };
    const built = buildRuleBody(whole, zone, bareType);

    if (built.kind === 'invalid') {
      return { kind: 'invalid', message: `Rule ${String(index + 1)}: ${built.message}` };
    }

    const { name: _name, ...body } = built.body;

    if (!isNarrow(body)) {
      return {
        kind: 'invalid',
        message: `Rule ${String(index + 1)}: say what it allows, such as an action or a place. Without that it allows everything.`,
      };
    }

    rules.push({ ...body, ruling: 'allow' });
  }

  return {
    kind: 'built',
    input: { title: draft.title.trim(), rules, ...(until === null ? {} : { until }) },
  };
}

// Whether the rule says which actions it allows. A price, an end, a note or an exception alone still
// leaves every kind of action in.
function isNarrow(body: Omit<RuleInput, 'name'>): boolean {
  const { price: _price, ...impact } = body.impact ?? {};

  return (
    Object.keys(impact).length > 0 ||
    [body.effects, body.cause, body.subjects, body.uses, body.checks, body.condition].some(
      (part) => part !== undefined,
    )
  );
}
