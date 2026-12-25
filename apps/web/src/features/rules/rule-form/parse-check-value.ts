import { match } from 'ts-pattern';
import { formatCheckValue } from './format-check-value.ts';
import { parseLines } from './parse-lines.ts';
import type { CheckDraft, RuleCheck } from './types.ts';

// The check that a row of the form says, or null when its text is no number and the test needs one.
// Text you left alone keeps the type it had in the rule. New text is a number only when it is written as
// that number prints, so a phone number or a code such as 0412 stays text, and true or false is one.
export function parseCheckValue(check: CheckDraft): RuleCheck | null {
  const arg = check.arg.trim();
  const original = check.original;

  if (
    original !== undefined &&
    original.op === check.op &&
    original.op !== 'left-out' &&
    formatCheckValue(original) === check.value
  ) {
    return { ...original, arg };
  }

  const text = check.value.trim();

  return match(check.op)
    .returnType<RuleCheck | null>()
    .with('left-out', (op) => ({ arg, op }))
    .with('matches', 'first-words', (op) => ({ arg, op, value: text }))
    .with('in', (op) => ({
      arg,
      op,
      value: parseLines(check.value).map((line) => parseScalar(line)),
    }))
    .with('eq', (op) => ({ arg, op, value: parseScalar(text) }))
    .with('lt', 'gt', (op) =>
      text === '' || !Number.isFinite(Number(text)) ? null : { arg, op, value: Number(text) },
    )
    .exhaustive();
}

function parseScalar(text: string): string | number | boolean {
  if (text === 'true' || text === 'false') {
    return text === 'true';
  }

  const number = Number(text);

  return Number.isFinite(number) && String(number) === text ? number : text;
}
