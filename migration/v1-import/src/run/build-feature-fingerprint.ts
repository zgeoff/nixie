import type { KeyRing } from '@heynixie/events';
import type { StagedStore } from '../extension/types.ts';

// The kernel digests a feature's text this way too: under the feature's name, over the UTF-16 code
// units, as lower-case hex. A key in an imported record is found only while the two agree.
export function buildFeatureFingerprint(
  keyRing: Pick<KeyRing, 'fingerprint'>,
): StagedStore['fingerprint'] {
  return (feature, text) => keyRing.fingerprint(feature, Buffer.from(text, 'utf16le')).toHex();
}
