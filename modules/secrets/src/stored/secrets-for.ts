import { toTableReader } from '../tables/to-table-reader.ts';
import { buildSecretsMigration } from './build-secrets-migration.ts';
import { buildSecretsProjection } from './build-secrets-projection.ts';
import { findSecretLabel, readSecretValue } from './read-secret-value.ts';
import type {
  SecretAuditRow,
  SecretRef,
  SecretRow,
  SecretsSpec,
  SecretsTables,
  StoredSecrets,
  TableShape,
} from './types.ts';
import { writeSecretReplace, writeSecretVersion } from './write-secret-version.ts';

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
      names,
      scrub: spec.scrub,
    };

    return {
      subjectType: context.subjectType,
      migrations: [buildSecretsMigration(spec.type, names)],
      projection: buildSecretsProjection<Tables>(spec.type, context.kind, names),
      create: async (tx, value, meta) => {
        const ref = parseSecretRef(tx.newID());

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

        return { ref, label: meta.label, version: 1 };
      },
      replace: (tx, ref, value, options) =>
        writeSecretReplace(tx, context, { ref, value, base: options.base }),
      list: async (tx) => {
        const rows = await toTableReader<SecretRow>(tx.db)
          .selectFrom(names.current)
          .select(['ref', 'version', 'event_id'])
          .orderBy('seq')
          .execute();

        const payloads = await tx.readPayloads(rows.map((row) => row.event_id));

        return rows.map((row) => ({
          ref: parseSecretRef(row.ref),
          label: findSecretLabel(payloads.get(row.event_id)),
          version: row.version,
        }));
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

        const payloads = await tx.readPayloads(rows.map((row) => row.event_id));

        for (const opened of payloads.values()) {
          if (opened.kind === 'present' && typeof opened.payload['value'] === 'string') {
            spec.scrub.add(opened.payload['value']);
          }
        }
      },
      source: (ref, read) => ({
        read: () => read((tx) => readSecretValue(tx, names, ref)),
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
