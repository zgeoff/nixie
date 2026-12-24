import { buildHostForms } from '../scrub/build-host-forms.ts';
import { buildValueForms } from '../scrub/build-value-forms.ts';
import { scrubText } from '../scrub/scrub-text.ts';
import { makeTextScanner } from './make-text-scanner.ts';
import type { ScanOptions } from './types.ts';

// Whether a text holds a secret that nixie doesn't keep yet, in any form that a scan finds a kept one
// in. It looks for one of any length.
export function isSecretInText(
  secret: string,
  text: string,
  options: Pick<ScanOptions, 'isAddress'> = {},
): boolean {
  const forms = buildValueForms(secret);
  const hostForms = buildHostForms(secret, forms);

  const scanText = makeTextScanner({
    scrubText: (scanned) => scrubText(scanned, forms),
    isInHost: (host) => scrubText(host, hostForms) !== host,
  });

  return scanText(text, { ...options, shapes: false }) !== null;
}
