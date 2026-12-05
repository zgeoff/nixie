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
  if (request.op === 'add') {
    const fields = request.fields;

    if (fields.kind === 'card') {
      return {
        op: request.op,
        kind: fields.kind,
        label: await keyText(key, fields.label),
        currency: fields.currency ?? null,
        number: await keyText(key, fields.secret.number),
        expiry: await keyText(key, fields.secret.expiry),
        code: await keyText(key, fields.secret.code),
        frameOrigins: fields.frameOrigins ?? [],
        group: fields.group ?? null,
        monthlyBudget: fields.monthlyBudget ?? null,
      };
    }

    return {
      op: request.op,
      kind: fields.kind,
      label: await keyText(key, fields.label),
      origins: fields.origins,
      username: fields.username,
      password: await keyText(key, fields.secret.password),
      group: fields.group ?? null,
      isAssistantOwned: fields.isAssistantOwned,
    };
  }

  if (request.op === 'update') {
    const fields = request.fields;

    return {
      op: request.op,
      account: fields.account,
      group: fields.group ?? null,
      password: fields.secret === undefined ? null : await keyText(key, fields.secret.password),
      monthlyBudget: fields.monthlyBudget ?? null,
    };
  }

  if (request.op === 'forget') {
    return { op: request.op, account: request.account };
  }

  return { op: request.op, name: request.name };
}

async function keyText(key: CryptoKey, value: string): Promise<string> {
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(`vault_write:${value}`),
  );

  return new Uint8Array(signature).toHex();
}
