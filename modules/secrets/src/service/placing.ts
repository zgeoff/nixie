import type { JsonObject, ReadTx, WriteTx } from '@heynixie/kernel';
import { z } from 'zod';
import { parseBinding } from '../binding/parse-binding.ts';
import type { SecretRef, SecretsScope } from '../stored/types.ts';
import type { Binding } from '../types.ts';
import type { OwnGrant } from './attach-key.ts';
import { HOLDING_KINDS } from './holdings-projection.ts';
import type { ServiceTables } from './holdings-projection.ts';

type ServiceScope = SecretsScope<'secrets', 'secret', ServiceTables>;

// What one secret has of its own, in place of its feature's defaults.
export interface OwnPlacing {
  readonly binding?: Binding;
  readonly grant?: OwnGrant;
}

// seq moves with each change of it. lost: it had one of its own, which nixie can no longer read.
export type Placing = { readonly isOff: boolean; readonly seq: number } & (
  | { readonly kind: 'default' }
  | { readonly kind: 'lost' }
  | ({ readonly kind: 'own' } & OwnPlacing)
);

const sealed = z.object({
  binding: z.unknown().optional(),
  grant: z
    .custom<OwnGrant>(
      (value) => typeof value === 'object' && value !== null && 'clientSecret' in value,
    )
    .optional(),
});

export async function readPlacing(tx: ReadTx<ServiceScope>, ref: SecretRef): Promise<Placing> {
  const off = await tx.db
    .selectFrom('secrets_off')
    .select('ref')
    .where('ref', '=', ref)
    .executeTakeFirst();

  const row = await tx.db
    .selectFrom('secrets_bindings')
    .select(['event_id', 'seq'])
    .where('ref', '=', ref)
    .executeTakeFirst();

  const isOff = off !== undefined;

  if (row === undefined) {
    return { kind: 'default', isOff, seq: 0 };
  }

  const opened = await tx.readPayload(row.event_id);

  if (opened.kind !== 'present') {
    return { kind: 'lost', isOff, seq: row.seq };
  }

  const own = sealed.parse(opened.payload);

  return {
    kind: 'own',
    isOff,
    seq: row.seq,
    ...(own.binding === undefined ? {} : { binding: parseBinding(own.binding) }),
    ...(own.grant === undefined ? {} : { grant: own.grant }),
  };
}

// Seals it beside the secret. The one before it is forgotten in the same write.
export async function writePlacing(
  tx: WriteTx<ServiceScope>,
  ref: SecretRef,
  own: OwnPlacing,
): Promise<void> {
  const before = await tx.db
    .selectFrom('secrets_bindings')
    .select('subject_id')
    .where('ref', '=', ref)
    .executeTakeFirst();

  const payload: JsonObject = z.record(z.string(), z.json()).parse(structuredClone(own));

  await tx.append({
    kind: HOLDING_KINDS.bound,
    subject: tx.newSubject('secrets.secret'),
    clear: { ref },
    payload,
  });

  if (before !== undefined) {
    await tx.forget({ type: 'secrets.secret', id: before.subject_id });
  }
}
