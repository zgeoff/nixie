import type { VaultWriteRequest } from '@heynixie/contract';

// The digest that a passkey tap for a change in the vault binds to: the SHA-256 of the request's
// canonical JSON, with the label and each secret field replaced by an HMAC under a server key, so the
// digest in the record of a used tap gives no way to test a guess without the key.
export async function readVaultDigest(key: CryptoKey, request: VaultWriteRequest): Promise<string> {
  const canonicalRequest = await readCanonicalRequest(key, request);

  const canonical = JSON.stringify(canonicalRequest);

  return new Bun.CryptoHasher('sha256').update(canonical).digest('hex');
}

async function readCanonicalRequest(key: CryptoKey, request: VaultWriteRequest) {
  if (request.op === 'update') {
    const fields = request.fields;

    return {
      op: request.op,
      account: fields.account,
      group: fields.group ?? null,
      password: fields.secret === undefined ? null : await keyText(key, fields.secret.password),
    };
  }

  return { op: request.op, account: request.account };
}

async function keyText(key: CryptoKey, value: string): Promise<string> {
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(`vault_write:${value}`),
  );

  return new Uint8Array(signature).toHex();
}
