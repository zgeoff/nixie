import { buildGuardedForms, hasMarkedForm } from '@heynixie/egress/credential';
import { ownValueRule } from '../constants';
import type { SecretFinder } from '../types';
import { buildURLForms } from './build-url-forms';
import { findSecret } from './find-secret';

// Makes a finder that reads the own values at each scan and reports `nixie-secret` for a URL that
// holds one of them in any form the shared value forms cover, as given or decoded, and otherwise
// reports what findSecret reports. A value shorter than the minimum is never matched.
export function makeSecretFinder(
  readOwnValues: () => readonly string[],
  minChars: number,
): SecretFinder {
  return (url) => {
    const forms = buildGuardedForms(
      readOwnValues().map((value) => ({ value, kind: 'text', marker: '' })),
      minChars,
    );

    const [given = '', decoded = ''] = buildURLForms(url);
    const isHolding = hasMarkedForm(given, forms) || hasMarkedForm(decoded, forms);

    return isHolding ? { rule: ownValueRule } : findSecret(url);
  };
}
