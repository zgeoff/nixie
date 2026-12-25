import type { SecretPayload, SecretsScope, SecretsWriteTx, TableShape } from './types.ts';
import type { SecretContext } from './write-secret-version.ts';

// Keeps the private half of a new key pair. Nothing sends it, so the scrub never meets it.
export async function writeKeyPair<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
>(
  tx: SecretsWriteTx<SecretsScope<Owner, Type, Tables>>,
  context: SecretContext<Owner, Type>,
  sealed: Omit<SecretPayload, 'value'> & { readonly signingKey: string },
  ref: string,
): Promise<void> {
  await tx.append({
    kind: context.kind,
    subject: tx.newSubject(context.subjectType),
    clear: { secret: { ref, version: 1, change: 'created' } },
    copies: [],
    payload: {
      signingKey: sealed.signingKey,
      label: sealed.label,
      ...(sealed.shortID === null ? {} : { shortID: sealed.shortID }),
    },
  });
}
