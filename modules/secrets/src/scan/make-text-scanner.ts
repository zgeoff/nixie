import type { SecretScrub } from '../types.ts';
import { buildHostTexts } from './build-host-texts.ts';
import { decodePercentEncoding } from './decode-percent-encoding.ts';
import { findSecret } from './find-secret.ts';
import type { ScanOptions, SecretMatch } from './types.ts';

// The rule that every value nixie knows matches under.
const KEPT_RULE = 'kept';

type TextScanner = (text: string, options: ScanOptions) => SecretMatch | null;

// Finds a value the scrub knows in the text as given or percent-decoded, or in the host of an
// address as it leaves, then a public shape.
export function makeTextScanner(scrub: Pick<SecretScrub, 'scrubText' | 'isInHost'>): TextScanner {
  const hasKept = (text: string): boolean => scrub.scrubText(text) !== text;

  return (text, options) => {
    const hosts = options.isAddress === true ? buildHostTexts(text) : [];

    if (
      hasKept(text) ||
      hasKept(decodePercentEncoding(text)) ||
      hosts.some((host) => scrub.isInHost(host))
    ) {
      return { rule: KEPT_RULE };
    }

    return options.shapes ? findSecret(text) : null;
  };
}
