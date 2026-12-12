import type { SecretFinder } from '../types';
import { findSecret } from './find-secret';
import { makeOwnValueFinder } from './make-own-value-finder';

// Makes a finder that reads the own values at each scan and reports `nixie-secret` for a URL that
// holds one of them in any form the shared value forms cover, as given or decoded, and otherwise
// reports what findSecret reports. A value shorter than the minimum is never matched.
export function makeSecretFinder(
  readOwnValues: () => readonly string[],
  minChars: number,
): SecretFinder {
  const findOwnValue = makeOwnValueFinder(readOwnValues, minChars);

  return (url) => findOwnValue(url) ?? findSecret(url);
}
