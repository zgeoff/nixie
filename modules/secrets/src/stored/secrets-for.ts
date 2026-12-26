import type { ReadTx, Scope } from '@heynixie/kernel';
import { collectHiddenTexts } from '../parts/collect-hidden-texts.ts';
import { isTooShortToScrub } from '../scrub/is-too-short-to-scrub.ts';
import { toTableReader } from '../tables/to-table-reader.ts';
import { buildSecretMark } from './build-secret-mark.ts';
import { buildSecretsMigration } from './build-secrets-migration.ts';
import { buildSecretsProjection } from './build-secrets-projection.ts';
import { findSecretPayload } from './find-secret-payload.ts';
import { readCurrentRow, readSecretValue, readSecretVersion } from './read-secret-value.ts';
import { readSigningKey } from './read-signing-key.ts';
import type {
  SecretAuditRow,
  SecretRef,
  SecretRow,
  SecretsSpec,
  SecretsTables,
  StoredSecrets,
  TableShape,
} from './types.ts';
import { writeKeyPair } from './write-key-pair.ts';
import { writeRenewalMark } from './write-renewal-mark.ts';
import { writeSecretDrop } from './write-secret-drop.ts';
import {
  writeSealedVersion,
  writeSecretReplace,
  writeSecretSeal,
  writeSecretVersion,
  writeSecretWithdrawal,
} from './write-secret-version.ts';

type SecretsTablesCheck<Tables, Owner extends string, Type extends string> =
  Tables extends SecretsTables<Owner, Type>
    ? unknown
    : {
        readonly missingTables: `add SecretsTables<'${Owner}', '${Type}'> to the feature's tables`;
      };

export type SecretsFactory<Tables extends TableShape<Tables>> = <
  const Owner extends string,
  const Type extends string,
>(
  spec: SecretsSpec<Owner, Type> & SecretsTablesCheck<Tables, Owner, Type>,
) => StoredSecrets<Owner, Type, Tables>;

interface DbHolder {
  readonly db: object;
}

// An owner declares its stored secrets once, curried on its own tables, and spreads the migrations
// and projection into its own definition. The owner reads labels and versions, and hands a use the
// source, never the value.
export function secretsFor<Tables extends TableShape<Tables>>(): SecretsFactory<Tables> {
  return (spec) => {
    const names = {
      current: `${spec.owner}_${spec.type}_current`,
      audit: `${spec.owner}_${spec.type}_audit`,
    };

    const context = {
      subjectType: `${spec.owner}.${spec.type}` as const,
      kind: `${spec.owner}.${spec.type}-stored` as const,
      renewalKind: `${spec.owner}.${spec.type}-renewal` as const,
      names,
      scrub: spec.scrub,
    };

    // The event of each version that a removal wrote.
    const readWithdrawnEvents = async (tx: DbHolder): Promise<Set<string>> => {
      const withdrawn = await toTableReader<SecretAuditRow>(tx.db)
        .selectFrom(names.audit)
        .select('event_id')
        .where('change', '=', 'withdrawn')
        .execute();

      return new Set(withdrawn.map((line) => line.event_id));
    };

    return {
      subjectType: context.subjectType,
      migrations: [buildSecretsMigration(spec.type, names)],
      projection: buildSecretsProjection<Tables>(
        spec.type,
        { stored: context.kind, renewal: context.renewalKind },
        names,
      ),
      create: async (tx, value, meta) => {
        const ref = parseSecretRef(`${meta.prefix ?? ''}${tx.newID()}`);

        await writeSecretVersion(
          tx,
          context,
          { value, label: meta.label, shortID: meta.shortID ?? null },
          {
            ref,
            version: 1,
            change: 'created',
          },
        );

        return {
          ref,
          label: meta.label,
          version: 1,
          isEnded: false,
          isTooShortToScrub: isTooShortToScrub(value),
          keyID: null,
          isKeyPair: false,
          fingerprint: buildFingerprint(tx, value),
        };
      },
      createSealed: async (tx, keyID, meta, seal) => {
        const ref = parseSecretRef(`${meta.prefix ?? ''}${tx.newID()}`);

        await writeSealedVersion(
          tx,
          context,
          { sealed: seal(ref), label: meta.label, shortID: meta.shortID ?? null },
          { ref, version: 1, change: 'created', keyID },
        );

        return ref;
      },
      createKeyPair: async (tx, privateKey, meta) => {
        const ref = parseSecretRef(`${meta.prefix ?? ''}${tx.newID()}`);

        await writeKeyPair(
          tx,
          context,
          { signingKey: privateKey, label: meta.label, shortID: meta.shortID ?? null },
          ref,
        );

        return ref;
      },
      readSigningKey: (tx, ref) => readSigningKey(tx, context, ref),
      replace: (tx, ref, value, options) =>
        writeSecretReplace(tx, context, {
          ref,
          value,
          base: options.base,
          old: options.old ?? 'forgotten',
        }),
      seal: (tx, ref, keyID, sealed) => writeSecretSeal(tx, context, { ref, keyID, sealed }),
      open: async (tx, ref, value) => {
        const row = await readCurrentRow(tx, names, ref);

        return row === undefined
          ? { kind: 'missing' }
          : writeSecretReplace(tx, context, {
              ref,
              value,
              base: row.version,
              old: 'forgotten',
              change: 'opened',
            });
      },
      listSealed: async (tx, only) => {
        const all = toTableReader<SecretRow>(tx.db)
          .selectFrom(names.current)
          .select(['ref', 'event_id', 'key_id'])
          .where('key_id', 'is not', null)
          .orderBy('seq');

        const rows = await (
          'refs' in only
            ? all.where('ref', 'in', [...only.refs])
            : all.where('key_id', '=', only.keyID)
        ).execute();

        const payloads = await tx.readPayloads(rows.map((row) => row.event_id));

        return rows.flatMap((row) =>
          row.key_id === null
            ? []
            : [
                {
                  ref: parseSecretRef(row.ref),
                  keyID: row.key_id,
                  sealed:
                    findSecretPayload(context.kind, payloads.get(row.event_id))?.sealed ?? null,
                },
              ],
        );
      },
      listKeyIDs: async (tx) => {
        const rows = await toTableReader<SecretRow>(tx.db)
          .selectFrom(names.current)
          .select(['ref', 'key_id'])
          .where('key_id', 'is not', null)
          .orderBy('seq')
          .execute();

        return rows.flatMap((row) =>
          row.key_id === null ? [] : [{ ref: parseSecretRef(row.ref), keyID: row.key_id }],
        );
      },
      list: async (tx) => {
        const rows = await toTableReader<SecretRow>(tx.db)
          .selectFrom(names.current)
          .select(['ref', 'version', 'event_id', 'is_ended', 'key_id'])
          .orderBy('seq')
          .execute();

        const payloads = await tx.readPayloads(rows.map((row) => row.event_id));

        return rows.map((row) => {
          const sealed = findSecretPayload(context.kind, payloads.get(row.event_id));
          const value = sealed?.value ?? null;

          return {
            ref: parseSecretRef(row.ref),
            label: sealed?.label ?? null,
            version: row.version,
            isEnded: row.is_ended === 1,
            isTooShortToScrub:
              row.key_id === null ? value !== null && isTooShortToScrub(value) : null,
            keyID: row.key_id,
            isKeyPair: sealed !== null && sealed.signingKey !== null,
            fingerprint: value === null ? null : buildFingerprint(tx, value),
          };
        });
      },
      audit: async (tx, ref) => {
        const rows = await toTableReader<SecretAuditRow>(tx.db)
          .selectFrom(names.audit)
          .selectAll()
          .where('ref', '=', ref)
          .orderBy('version')
          .execute();

        return rows.map((row) => ({
          version: row.version,
          change: row.change,
          atMs: row.at_ms,
          actorID: row.actor_id,
        }));
      },
      readKeptVersion: async (tx, ref) => {
        const row = await toTableReader<SecretRow>(tx.db)
          .selectFrom(names.current)
          .select(['version', 'event_id'])
          .where('ref', '=', ref)
          .executeTakeFirst();

        if (row === undefined) {
          return null;
        }

        const withdrawn = await toTableReader<SecretAuditRow>(tx.db)
          .selectFrom(names.audit)
          .select('event_id')
          .where('event_id', '=', row.event_id)
          .where('change', '=', 'withdrawn')
          .executeTakeFirst();

        return withdrawn === undefined ? row.version : null;
      },
      readIntoScrub: async (tx, findShape, only) => {
        const all = toTableReader<SecretAuditRow>(tx.db)
          .selectFrom(names.audit)
          .select(['event_id', 'ref'])
          .orderBy('event_id');

        const rows = await (only === undefined ? all : all.where('ref', '=', only)).execute();
        const payloads = await tx.readPayloads(rows.map((row) => row.event_id));

        for (const row of rows) {
          const sealed = findSecretPayload(context.kind, payloads.get(row.event_id));
          const value = sealed?.value ?? null;

          if (value !== null) {
            for (const hidden of collectHiddenTexts(value, findShape?.(parseSecretRef(row.ref)))) {
              const mark = buildSecretMark(row.ref, sealed?.shortID ?? null, hidden.noun);

              spec.scrub.add(hidden.text, { hide: hidden.hide, mark });
            }
          }
        }
      },
      readKeyID: async (tx, ref) => {
        const row = await readCurrentRow(tx, names, ref);

        return row?.key_id ?? null;
      },
      readValues: async (tx) => {
        const rows = await toTableReader<SecretRow>(tx.db)
          .selectFrom(names.current)
          .select(['event_id', 'ref'])
          .where('key_id', 'is', null)
          .execute();

        const payloads = await tx.readPayloads(rows.map((row) => row.event_id));

        return new Map(
          rows.flatMap((row) => {
            const value =
              findSecretPayload(context.kind, payloads.get(row.event_id))?.value ?? null;

            return value === null ? [] : [[parseSecretRef(row.ref), value] as const];
          }),
        );
      },
      readValue: (tx, ref) => readSecretValue(tx, context, ref),
      source: (ref, read) => ({
        read: () => read((tx) => readSecretValue(tx, context, ref)),
      }),
      withdraw: (tx, ref) => writeSecretWithdrawal(tx, context, ref),
      drop: (tx, ref) => writeSecretDrop(tx, context, ref),
      listRenewedAt: async (tx) => {
        const rows = await toTableReader<SecretRow>(tx.db)
          .selectFrom(names.current)
          .select(['ref', 'event_id', 'renewed_at_ms', 'is_ended'])
          .orderBy('renewed_at_ms')
          .execute();

        const withdrawn = await readWithdrawnEvents(tx);

        return rows
          .filter((row) => !withdrawn.has(row.event_id))
          .map((row) => ({
            ref: parseSecretRef(row.ref),
            renewedAtMs: row.renewed_at_ms,
            isEnded: row.is_ended === 1,
          }));
      },
      listWithdrawn: async (tx) => {
        const rows = await toTableReader<SecretRow>(tx.db)
          .selectFrom(names.current)
          .select(['ref', 'event_id'])
          .orderBy('seq')
          .execute();

        const ended = await readWithdrawnEvents(tx);

        return rows.filter((row) => ended.has(row.event_id)).map((row) => parseSecretRef(row.ref));
      },
      erase: async (tx, ref) => {
        const row = await toTableReader<SecretRow>(tx.db)
          .selectFrom(names.current)
          .select('subject_id')
          .where('ref', '=', ref)
          .executeTakeFirst();

        if (row !== undefined) {
          await tx.forget({ type: context.subjectType, id: row.subject_id });
        }
      },
      lastSource: (ref, read) => ({
        read: async () => {
          const found = await read((tx) => readSecretVersion(tx, context, ref));

          return found.kind === 'present' && found.isWithdrawn
            ? { kind: 'present', value: found.value, isUnsure: found.isUnsure }
            : { kind: 'missing' };
        },
      }),
      slot: (ref, access) => ({
        read: async () => {
          const found = await access.read((tx) => readSecretVersion(tx, context, ref));

          return found.kind === 'present' && !found.isWithdrawn
            ? {
                kind: 'present',
                value: found.value,
                version: found.version,
                isUnsure: found.isUnsure,
                isEnded: found.isEnded,
              }
            : { kind: 'missing' };
        },
        write: async (value, base) => {
          const replaced = await access.write((tx) =>
            writeSecretReplace(tx, context, { ref, value, base, old: 'dropped' }),
          );

          return replaced.kind === 'applied' ? 'saved' : replaced.kind;
        },
        mark: (base, mark) =>
          access.write((tx) => writeRenewalMark(tx, context, { ref, base, ...mark })),
      }),
    };
  };
}

const FINGERPRINT_LENGTH = 8;

function buildFingerprint(tx: Pick<ReadTx<Scope>, 'fingerprint'>, value: string): string {
  return tx.fingerprint(`the value of a secret: ${value}`).slice(0, FINGERPRINT_LENGTH);
}

// A ref a feature kept in its own tables, typed again for the secrets calls.
export function parseSecretRef(value: string): SecretRef {
  if (!isSecretRef(value)) {
    throw new Error('a secret ref is never empty');
  }

  return value;
}

function isSecretRef(value: string): value is SecretRef {
  return value.length > 0;
}
