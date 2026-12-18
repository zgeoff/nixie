import { toTableReader } from '../tables/to-table-reader.ts';
import { buildSecretsMigration } from './build-secrets-migration.ts';
import { buildSecretsProjection } from './build-secrets-projection.ts';
import {
  readIsWithdrawn,
  readSecretLabel,
  readSecretValue,
  readSecretVersion,
} from './read-secret-value.ts';
import type {
  SecretAuditRow,
  SecretRef,
  SecretRow,
  SecretsSpec,
  SecretsTables,
  StoredSecrets,
  TableShape,
} from './types.ts';
import { writeRenewalMark } from './write-renewal-mark.ts';
import {
  writeSecretReplace,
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

// A feature declares its stored secrets once, curried on its own tables, and spreads the
// migrations and projection into its own definition. The feature reads labels and versions, and
// hands a holder a bound fetch over the source, never the value.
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
          { value, label: meta.label },
          {
            ref,
            version: 1,
            change: 'created',
          },
        );

        return { ref, label: meta.label, version: 1, isEnded: false };
      },
      replace: (tx, ref, value, options) =>
        writeSecretReplace(tx, context, { ref, value, base: options.base }),
      list: async (tx) => {
        const rows = await toTableReader<SecretRow>(tx.db)
          .selectFrom(names.current)
          .select(['ref', 'version', 'event_id', 'is_ended'])
          .orderBy('seq')
          .execute();

        return Promise.all(
          rows.map(async (row) => {
            const label = await readSecretLabel(tx, row.event_id);

            return {
              ref: parseSecretRef(row.ref),
              label,
              version: row.version,
              isEnded: row.is_ended === 1,
            };
          }),
        );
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
      readIntoScrub: async (tx) => {
        const rows = await toTableReader<SecretAuditRow>(tx.db)
          .selectFrom(names.audit)
          .select('event_id')
          .orderBy('event_id')
          .execute();

        for (const row of rows) {
          const opened = await tx.readPayload(row.event_id);

          if (opened.kind === 'present' && typeof opened.payload['value'] === 'string') {
            spec.scrub.add(opened.payload['value']);
          }
        }
      },
      source: (ref, read) => ({
        read: () => read((tx) => readSecretValue(tx, names, ref)),
      }),
      withdraw: (tx, ref) => writeSecretWithdrawal(tx, context, ref),
      listWithdrawn: async (tx) => {
        const rows = await toTableReader<SecretRow>(tx.db)
          .selectFrom(names.current)
          .select(['ref', 'event_id'])
          .orderBy('seq')
          .execute();

        const withdrawn: SecretRef[] = [];

        for (const row of rows) {
          const isWithdrawn = await readIsWithdrawn(tx, names, row.event_id);

          if (isWithdrawn) {
            withdrawn.push(parseSecretRef(row.ref));
          }
        }

        return withdrawn;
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
          const found = await read((tx) => readSecretVersion(tx, names, ref));

          return found.kind === 'present' && found.isWithdrawn
            ? { kind: 'present', value: found.value, isUnsure: found.isUnsure }
            : { kind: 'missing' };
        },
      }),
      slot: (ref, access) => ({
        read: async () => {
          const found = await access.read((tx) => readSecretVersion(tx, names, ref));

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
            writeSecretReplace(tx, context, { ref, value, base }),
          );

          return replaced.kind === 'applied' ? 'saved' : replaced.kind;
        },
        mark: (base, mark) =>
          access.write((tx) => writeRenewalMark(tx, context, { ref, base, ...mark })),
      }),
    };
  };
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
