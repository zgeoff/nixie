import { parseLocalTime } from '../../system/questions/parse-local-time.ts';
import { buildRuleBody } from '../../system/rule-form/build-rule-body.ts';
import type { RuleDraft } from '../../system/rule-form/types.ts';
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
export function buildMandateInput(draft: MandateDraft, zone: string): BuiltMandate {
  if (draft.title.trim() === '') {
    return { kind: 'invalid', message: 'Give the mandate a title.' };
  }

  const until = draft.ends === '' ? null : parseLocalTime(draft.ends, zone);

  if (draft.ends !== '' && until === null) {
    return { kind: 'invalid', message: 'Pick a date and a time for the end.' };
  }

  const rules: MandateInput['rules'][number][] = [];

  for (const [index, rule] of draft.rules.entries()) {
    const built = buildRuleBody({ ...rule, name: 'mandate rule', ruling: 'allow' }, zone);

    if (built.kind === 'invalid') {
      return { kind: 'invalid', message: `Rule ${String(index + 1)}: ${built.message}` };
    }

    const { name: _name, ...body } = built.body;

    if (Object.keys(body).every((key) => key === 'ruling' || key === 'note')) {
      return {
        kind: 'invalid',
        message: `Rule ${String(index + 1)}: say what it allows. An empty rule allows everything.`,
      };
    }

    rules.push({ ...body, ruling: 'allow' });
  }

  return {
    kind: 'built',
    input: { title: draft.title.trim(), rules, ...(until === null ? {} : { until }) },
  };
}
