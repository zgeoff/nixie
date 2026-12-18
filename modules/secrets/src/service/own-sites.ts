import type { JsonObject, ReadTx, WriteTx } from '@heynixie/kernel';
import { z } from 'zod';
import { parseBinding } from '../binding/parse-binding.ts';
import type { SecretRef, SecretsScope } from '../stored/types.ts';
import type { SignIn, Sites } from './attach-key.ts';
import { SITES_KINDS } from './sites-projection.ts';
import type { ServiceTables } from './sites-projection.ts';

type ServiceScope = SecretsScope<'secrets', 'secret', ServiceTables>;

// What one secret has of its own, in place of its feature's defaults.
export interface OwnSites {
  readonly sites?: Sites;
  readonly signIn?: SignIn;
}

// lost: it had some of its own, which nixie can no longer read.
export type SitesRead =
  | { readonly kind: 'default' }
  | { readonly kind: 'lost' }
  | ({ readonly kind: 'own' } & OwnSites);

const sealed = z.object({
  sites: z.unknown().optional(),
  signIn: z
    .custom<SignIn>(
      (value) => typeof value === 'object' && value !== null && 'clientSecret' in value,
    )
    .optional(),
});

export async function readOwnSites(tx: ReadTx<ServiceScope>, ref: SecretRef): Promise<SitesRead> {
  const row = await tx.db
    .selectFrom('secrets_sites')
    .select('event_id')
    .where('ref', '=', ref)
    .executeTakeFirst();

  if (row === undefined) {
    return { kind: 'default' };
  }

  const opened = await tx.readPayload(row.event_id);

  if (opened.kind !== 'present') {
    return { kind: 'lost' };
  }

  const own = sealed.parse(opened.payload);

  return {
    kind: 'own',
    ...(own.sites === undefined ? {} : { sites: parseBinding(own.sites) }),
    ...(own.signIn === undefined ? {} : { signIn: own.signIn }),
  };
}

// Seals them beside the secret. The ones before are forgotten in the same write.
export async function writeOwnSites(
  tx: WriteTx<ServiceScope>,
  ref: SecretRef,
  own: OwnSites,
): Promise<void> {
  const before = await tx.db
    .selectFrom('secrets_sites')
    .select('subject_id')
    .where('ref', '=', ref)
    .executeTakeFirst();

  const payload: JsonObject = z.record(z.string(), z.json()).parse(structuredClone(own));

  await tx.append({
    kind: SITES_KINDS.changed,
    subject: tx.newSubject('secrets.secret'),
    clear: { ref },
    payload,
  });

  if (before !== undefined) {
    await tx.forget({ type: 'secrets.secret', id: before.subject_id });
  }
}
