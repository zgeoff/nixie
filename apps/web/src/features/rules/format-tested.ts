import { match } from 'ts-pattern';
import type { Tested } from './types.ts';

// What the rules would decide for the sample action, with each rule that decided it, by name when
// the page knows it.
export function formatTested(tested: Tested, names: ReadonlyMap<string, string>): string {
  const verdict = match(tested.kind)
    .with('allow', () => 'Allowed')
    .with('ask', () => 'Asks you first')
    .with('deny', () => 'Refused')
    .exhaustive();

  const credits = tested.credits.map((credit) => {
    const name = credit.isDraft ? 'your draft' : (names.get(credit.rule) ?? `rule ${credit.rule}`);

    return `${name} (version ${String(credit.version)})`;
  });

  const reason = tested.text === '' ? '' : `: ${tested.text}`;
  const by = credits.length === 0 ? '' : `. Decided by ${credits.join(', ')}`;

  return `${verdict}${reason}${by}.`;
}
