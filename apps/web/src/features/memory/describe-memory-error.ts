import { readRefusalCode } from '../../system/act/read-refusal-code.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';

const refusals: Readonly<Record<string, string>> = {
  NOT_FOUND: 'Nothing changed: this item is gone.',
  DAMAGED: "Nothing changed: nixie can't read this item. You can still forget it.",
  STALE_VERSION: 'Nothing changed: this item changed after the page showed it.',
  NOT_ACTIVE: 'Nothing changed: this item is retired.',
  NOT_RETIRED: 'Nothing changed: this item is not retired.',
  UNTIL_PASSED: 'Nothing changed: this item has passed its end time.',
  PINNED_CORE_FULL:
    'Nothing changed: the pinned core has no room for this item. Unpin another item first.',
};

// Why a change of an item failed, by the refusal's code, because its message speaks to the assistant.
// own holds the page's words for a code that reads otherwise there.
export function describeMemoryError(
  error: unknown,
  own: Readonly<Record<string, string>> = {},
): string {
  const code = readRefusalCode(error);
  const refusal = code === null ? undefined : (own[code] ?? refusals[code]);

  return refusal ?? describePressError('The change did not finish.', error);
}
