import type { SecretScrub } from '../types.ts';
import { decodePercentEncoding } from './decode-percent-encoding.ts';
import { findSecret } from './find-secret.ts';
import type { ScanOptions, SecretMatch } from './types.ts';

// The rule that every value nixie knows matches under.
const KEPT_RULE = 'kept';

type TextScanner = (text: string, options: ScanOptions) => SecretMatch | null;

// Finds a value the scrub knows in the text as given or percent-decoded, then a public shape.
export function makeTextScanner(scrub: Pick<SecretScrub, 'scrubText'>): TextScanner {
  const hasKept = (text: string): boolean => scrub.scrubText(text) !== text;

  return (text, options) => {
    if (hasKept(text) || hasKept(decodePercentEncoding(text))) {
      return { rule: KEPT_RULE };
    }

    return options.shapes ? findSecret(text) : null;
  };
}
