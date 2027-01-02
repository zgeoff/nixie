import type { SubjectRef } from '../modules/types.ts';
import type { OfferedRule } from './find-rule-offer.ts';
import { parseRuleSentence } from './parse-rule-sentence.ts';

export type RuleNameFields = Pick<OfferedRule, 'checks' | 'uses'>;

export interface HeldSubject {
  // the value as the words hold it
  readonly value: string;
  readonly subject: SubjectRef;
}

const RECORD_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;

// Each thing that a rule in words may hold by its ID. A cause reads as its type, a space and its ID.
// An argument reads as its ID alone, so it may be of any type that the rule says the action uses, and
// only a read by that type tells.
export function collectRuleSubjects(words: string, rule: RuleNameFields = {}): HeldSubject[] {
  const causes = parseRuleSentence(words).flatMap((part) => {
    const space = part.text.indexOf(' ');

    return part.kind === 'code' && space > 0
      ? [
          {
            value: part.text,
            subject: { type: part.text.slice(0, space), id: part.text.slice(space + 1) },
          },
        ]
      : [];
  });

  const types = new Set(rule.uses?.map((used) => used.type));

  const ids = (rule.checks ?? [])
    .flatMap((check) => (check.op === 'eq' || check.op === 'in' ? [check.value].flat() : []))
    .filter((value) => typeof value === 'string' && RECORD_ID.test(value))
    .map(String);

  const given = [...new Set(ids)].flatMap((id) =>
    [...types].map((type) => ({ value: id, subject: { type, id } })),
  );

  return [...causes, ...given];
}
