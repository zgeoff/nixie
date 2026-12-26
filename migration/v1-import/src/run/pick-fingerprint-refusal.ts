import type { Fingerprint, Refusal } from '../types.ts';

// Compares the SHA-256 of both database files with the operator's fingerprint.
export function pickFingerprintRefusal(
  hashes: Fingerprint,
  fingerprint: Fingerprint,
): Refusal | null {
  const differ = [
    ...(hashes.nixieDB === fingerprint.nixieDB ? [] : ['nixie.db']),
    ...(hashes.keysDB === fingerprint.keysDB ? [] : ['keys.db']),
  ];

  if (differ.length === 0) {
    return null;
  }

  return {
    code: 'fingerprint-mismatch',
    detail: `${differ.join(' and ')} differ from the fingerprint; import the final stopped v1, or take the fingerprint again right after it stops`,
  };
}
