import { P, match } from 'ts-pattern';
import type { AskField } from '../../types.ts';

type ScrubText = (text: string) => string;

// Cuts known secrets from every word a card line shows. The ID of a file names what the kernel looks
// up, so it stays.
export function scrubField(field: AskField, scrubText: ScrubText): AskField {
  const label = scrubText(field.label);

  return match(field)
    .returnType<AskField>()
    .with({ file: P.nonNullable }, (shown) => ({ ...shown, label }))
    .with({ html: P.string }, (shown) => ({ label, html: scrubText(shown.html) }))
    .with({ value: P.string }, (shown) => ({ label, value: scrubText(shown.value) }))
    .exhaustive();
}
