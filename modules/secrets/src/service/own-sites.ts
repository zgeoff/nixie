import type { JsonObject, PayloadOpened, ReadTx, WriteTx } from '@heynixie/kernel';
import { z } from 'zod';
import { parseBinding } from '../binding/parse-binding.ts';
import type { SecretRef, SecretsScope } from '../stored/types.ts';
import type { SignIn, Sites } from './attach-use.ts';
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

const httpsURL = z
  .string()
  .refine((text) => URL.parse(text)?.protocol === 'https:', 'a sign-in goes only over https');

const httpsOrigin = httpsURL.refine(
  (text) => URL.parse(text)?.origin === text,
  'write a sign-in site as https://host, with nothing after',
);

const signInSchema = z.strictObject({
  tokenURL: httpsURL,
  revokeURL: httpsURL.exactOptional(),
  origins: z.array(httpsOrigin).min(1),
  clientID: z.string().min(1),
  clientSecret: z.string().min(1).exactOptional(),
  format: z.enum(['form', 'json']).exactOptional(),
});

const sealedSchema = z.object({
  sites: z.unknown().optional(),
  signIn: z.unknown().optional(),
});

// Throws for a sign-in that would renew anywhere but over https at the sites it names.
export function parseSignIn(value: unknown): SignIn {
  return signInSchema.parse(value);
}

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

  return parseOwnSites(opened);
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

      return [row.ref, opened === undefined ? { kind: 'lost' } : parseOwnSites(opened)];
    }),
  );
}

// What a sealed payload says of the sites, or lost when nixie can't open or read it.
function parseOwnSites(opened: PayloadOpened): SitesRead {
  if (opened.kind !== 'present') {
    return { kind: 'lost' };
  }

  const own = sealedSchema.safeParse(opened.payload);

  if (!own.success) {
    return { kind: 'lost' };
  }

  try {
    return {
      kind: 'own',
      ...(own.data.sites === undefined ? {} : { sites: parseBinding(own.data.sites) }),
      ...(own.data.signIn === undefined ? {} : { signIn: parseSignIn(own.data.signIn) }),
    };
  } catch {
    return { kind: 'lost' };
  }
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
