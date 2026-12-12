import { buildGuardedForms, hasMarkedForm } from '@heynixie/egress/credential';
import { ownValueRule } from '../constants';
import type { SecretFinder } from '../types';
import { buildURLForms } from './build-url-forms';

// Makes a finder that reads the own values at each scan and reports `nixie-secret` for a text that
// holds one of them in any form the shared value forms cover, as given or decoded. It runs no
// public rule. A value shorter than the minimum is never matched.
export function makeOwnValueFinder(
  readOwnValues: () => readonly string[],
  minChars: number,
): SecretFinder {
  return (text) => {
    const forms = buildGuardedForms(
      readOwnValues().map((value) => ({ value, kind: 'text', marker: '' })),
      minChars,
    );

    const [given = '', decoded = ''] = buildURLForms(text);
    const isHolding = hasMarkedForm(given, forms) || hasMarkedForm(decoded, forms);

    return isHolding ? { rule: ownValueRule } : null;
  };
}
