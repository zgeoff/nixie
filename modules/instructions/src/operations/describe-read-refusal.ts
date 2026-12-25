import { match } from 'ts-pattern';
import type { ReadRefusal } from '../schema/constants.ts';

export function describeReadRefusal(refusal: ReadRefusal): string {
  return match(refusal)
    .with(
      { kind: 'no-prompt' },
      (missing) => `No prompt has that name. The prompts are ${missing.prompts.join(', ')}.`,
    )
    .with({ kind: 'no-version', current: null }, () => 'That text has no versions yet.')
    .with(
      { kind: 'no-version' },
      (missing) =>
        `That version would not open or was never written. The version now is ${String(missing.current)}.`,
    )
    .exhaustive();
}
