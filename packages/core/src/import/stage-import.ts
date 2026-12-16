import { describeError } from '../describe-error.ts';
import { CORE_KINDS } from '../holds/core-kinds.ts';
import { buildHost } from '../host/build-host.ts';
import { writeActor } from '../host/install.ts';
import { migrateThenFinish } from '../host/migrate-then-finish.ts';
import type { Finish, MigratedThen } from '../host/migrate-then-finish.ts';
import { PARTIAL_STORE, readInstallation } from '../host/read-installation.ts';
import { systemClock } from '../system-clock.ts';
import type { Actor, AnyFeature, EventLog, Plan, Sql } from '../types.ts';

export interface StagedHold {
  readonly holdID: string;
  readonly heldEventID: string;
  readonly actor: Actor;
  readonly operation: string;
  readonly atMs: number;
}

export interface ImportSummary {
  readonly sourceFingerprint: string;
  readonly counts: Readonly<Record<string, number>>;
}

export interface StagedImport {
  readonly kind: 'staged';

  // Pass sql and log to importEvents.
  readonly transaction: <T>(work: (sql: Sql, log: EventLog) => T) => T;

  // Keeps the source's actorID.
  readonly actor: (sql: Sql, actor: Actor) => void;
  readonly hold: (sql: Sql, hold: StagedHold) => void;
  readonly activate: (summary: ImportSummary) => { readonly installationID: string };
}

type StageStep =
  | { readonly kind: 'staged'; readonly installationID: string }
  | { readonly kind: 'refused'; readonly reason: string };

export type StageResult = StagedImport | { readonly kind: 'refused'; readonly reason: string };

// Migrates and records an inactive installation, appending no event, so importEvents can run after
// it. start refuses the store until activate commits.
export function stageImport<const Features extends readonly AnyFeature[]>(
  plan: Pick<Plan<Features>, 'store' | 'keyRing' | 'features'>,
): StageResult {
  const store = plan.store;
  const host = buildHost(plan.features, plan.keyRing, []);

  if (host.kind === 'refused') {
    return { kind: 'refused', reason: host.issue };
  }

  const log = host.log;
  const before = store.transaction((sql) => readInstallation(store, sql));

  if (before.kind === 'partial') {
    return { kind: 'refused', reason: `partial: ${PARTIAL_STORE}` };
  }

  if (before.kind !== 'empty') {
    return {
      kind: 'refused',
      reason: `already-installed: installation ${before.installationID} exists`,
    };
  }

  // The staged row commits with the schema, so a crash leaves the store empty or staged, never
  // migrated with no installation.
  let migrated: MigratedThen<StageStep>;

  try {
    migrated = migrateThenFinish(
      store,
      host.schemas,
      systemClock.now(),
      (sql): Finish<StageStep> => {
        const current = readInstallation(store, sql).kind;

        if (current === 'staged' || current === 'active') {
          return { kind: 'roll-back', value: { kind: 'refused', reason: 'already-installed' } };
        }

        const key = log.checkKeyRing(sql);

        if (key.kind !== 'unbound') {
          return {
            kind: 'roll-back',
            value: { kind: 'refused', reason: `key: the log's key ring is ${key.kind}` },
          };
        }

        log.bindKeyRing(sql);

        const installationID = crypto.randomUUID();

        sql.run(
          'INSERT INTO core_installation (singleton, installation_id, created_at_ms) VALUES (1, ?, ?)',
          installationID,
          systemClock.now(),
        );

        return { kind: 'commit', value: { kind: 'staged', installationID } };
      },
    );
  } catch (error) {
    return { kind: 'refused', reason: `migrate: ${describeError(error)}` };
  }

  if (migrated.kind === 'refused') {
    return {
      kind: 'refused',
      reason: `migrate: ${migrated.owner}: ${migrated.reason}: ${migrated.detail}`,
    };
  }

  const staged = migrated.value;

  if (staged.kind === 'refused') {
    return staged;
  }

  let activated = false;

  const refuseAfterActivate = () => {
    if (activated) {
      throw new Error('the import is activated; start the installation instead');
    }
  };

  return Object.freeze({
    kind: 'staged' as const,
    transaction: <T>(work: (sql: Sql, eventLog: EventLog) => T): T => {
      refuseAfterActivate();

      return store.transaction((sql) => work(sql, log));
    },
    actor: (sql: Sql, actor: Actor) => {
      refuseAfterActivate();

      if (
        typeof actor.actorID !== 'string' ||
        actor.actorID === '' ||
        actor.actorID.startsWith('system/')
      ) {
        throw new Error(`import an actor with its source ID, not ${JSON.stringify(actor.actorID)}`);
      }

      writeActor(sql, actor, systemClock.now());
    },

    // The held event carries the input; the row only points at it. A projection that already
    // wrote the row leaves it as it is.
    hold: (sql: Sql, hold: StagedHold) => {
      refuseAfterActivate();

      const held = log.readEvent(sql, hold.heldEventID);

      if (
        held === null ||
        held.kind !== CORE_KINDS.held ||
        held.subject.type !== 'hold' ||
        held.subject.id !== hold.holdID
      ) {
        throw new Error(
          `import the ${CORE_KINDS.held} event ${hold.heldEventID} for hold ${hold.holdID} first`,
        );
      }

      // A rebuild drops the row of an erased held event, so the import refuses to write one.
      if (log.readPayload(sql, hold.heldEventID).kind === 'erased') {
        throw new Error(
          `import hold ${hold.holdID} with its held input, not the erased event ${hold.heldEventID}`,
        );
      }

      sql.run(
        `INSERT INTO core_holds (hold_id, held_event_id, actor_id, actor_role, operation, at_ms)
         VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (hold_id) DO NOTHING`,
        hold.holdID,
        hold.heldEventID,
        hold.actor.actorID,
        hold.actor.role,
        hold.operation,
        hold.atMs,
      );
    },
    activate: (summary: ImportSummary) => {
      refuseAfterActivate();

      store.transaction((sql) => {
        const owner = sql.get("SELECT actor_id FROM core_actors WHERE role = 'owner' LIMIT 1");

        if (owner === undefined) {
          throw new Error('import at least one actor with the role owner before activating');
        }

        sql.run(
          'UPDATE core_installation SET activated_at_ms = ?, source_fingerprint = ?, import_counts = ? WHERE installation_id = ?',
          systemClock.now(),
          summary.sourceFingerprint,
          JSON.stringify(summary.counts),
          staged.installationID,
        );
      });

      activated = true;

      return { installationID: staged.installationID };
    },
  });
}
