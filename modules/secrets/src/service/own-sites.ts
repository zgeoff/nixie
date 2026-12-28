import type { JsonObject, ReadTx, WriteTx } from '@heynixie/kernel';
import { z } from 'zod';
import type { SecretRef, SecretsScope } from '../stored/types.ts';
import type { Sites } from '../types.ts';
import type { KeptSignIn } from './attach-use.ts';
import { SITES_KINDS } from './sites-projection.ts';
import type { ServiceTables } from './sites-projection.ts';
import { toSitesRead } from './to-sites-read.ts';

type ServiceScope = SecretsScope<'secrets', 'secret', ServiceTables>;

// What one secret has of its own, in place of its feature's defaults.
export interface OwnSites {
  readonly sites?: Sites;
  readonly signIn?: KeptSignIn;
}

// lost: it had some of its own, which nixie can no longer read.
export type SitesRead =
  | { readonly kind: 'default' }
  | { readonly kind: 'lost' }
  | ({ readonly kind: 'own' } & OwnSites);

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

  return toSitesRead(opened);
}

// Every secret's own sites at once, by ref, in a few statements whatever their number.
export async function readAllOwnSites(
  tx: ReadTx<ServiceScope>,
): Promise<ReadonlyMap<string, SitesRead>> {
  const rows = await tx.db.selectFrom('secrets_sites').select(['ref', 'event_id']).execute();
  const payloads = await tx.readPayloads(rows.map((row) => row.event_id));

  return new Map(
    rows.map((row) => {
      const opened = payloads.get(row.event_id);

      return [row.ref, opened === undefined ? { kind: 'lost' } : toSitesRead(opened)];
    }),
  );
}

// Erases where a dropped secret might go, but leaves a damaged record in the log.
export async function writeSitesDrop(tx: WriteTx<ServiceScope>, ref: SecretRef): Promise<void> {
  const row = await tx.db
    .selectFrom('secrets_sites')
    .select('subject_id')
    .where('ref', '=', ref)
    .executeTakeFirst();

  if (row !== undefined) {
    await tx.dropWords({ type: 'secrets.secret', id: row.subject_id });
  }
}

// Seals them beside the secret, in place of what was kept. What was kept is only dropped when it
// reads as holding no client secret. A damaged one may hold one, so it is forgotten, which erases it.
export async function writeOwnSites(
  tx: WriteTx<ServiceScope>,
  ref: SecretRef,
  own: OwnSites,
  kept: SitesRead,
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

  if (before === undefined) {
    return;
  }

  const subject = { type: 'secrets.secret', id: before.subject_id } as const;
  const isPublic = kept.kind === 'own' && kept.signIn?.clientSecret === undefined;

  await (isPublic ? tx.dropWords(subject) : tx.forget(subject));
}
