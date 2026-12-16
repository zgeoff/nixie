import { describeError } from '../describe-error.ts';
import { systemClock } from '../system-clock.ts';
import type { Actor, AnyFeature, InstallPlan, Installed, Sql } from '../types.ts';
import { buildHost } from './build-host.ts';
import { describeSyncFailure } from './describe-sync-failure.ts';
import { migrateThenFinish } from './migrate-then-finish.ts';
import type { Finish, MigratedThen } from './migrate-then-finish.ts';
import { PARTIAL_STORE, readInstallation } from './read-installation.ts';

// Migrates every schema and records the installation and its actors as active, all in one
// transaction, so a refusal or failure leaves the store empty and install can run again. install
// runs only on an empty store, so it never finishes a partial import.
export function install<const Features extends readonly AnyFeature[]>(
  plan: InstallPlan<Features>,
  actors: readonly { readonly role: string }[],
): Installed {
  const roleIssue = findRoleIssue(actors);

  if (roleIssue !== null) {
    return { kind: 'refused', reason: 'check', detail: roleIssue };
  }

  const host = buildHost(plan.features, plan.keyRing, []);

  if (host.kind === 'refused') {
    return { kind: 'refused', reason: 'check', detail: host.issue };
  }

  const clock = plan.clock ?? systemClock;
  const before = plan.store.transaction((sql) => readInstallation(plan.store, sql));

  if (before.kind === 'partial') {
    return { kind: 'refused', reason: 'partial', detail: PARTIAL_STORE };
  }

  if (before.kind !== 'empty') {
    return {
      kind: 'refused',
      reason: 'already-installed',
      detail: `installation ${before.installationID} exists`,
    };
  }

  let migrated: MigratedThen<Installed>;

  try {
    migrated = migrateThenFinish(
      plan.store,
      host.schemas,
      clock.now(),
      (sql): Finish<Installed> => {
        const current = readInstallation(plan.store, sql);

        if (current.kind === 'staged' || current.kind === 'active') {
          return {
            kind: 'roll-back',
            value: {
              kind: 'refused',
              reason: 'already-installed',
              detail: `installation ${current.installationID} exists`,
            },
          };
        }

        const key = host.log.checkKeyRing(sql);

        if (key.kind !== 'unbound') {
          return {
            kind: 'roll-back',
            value: { kind: 'refused', reason: 'key', detail: `the log's key ring is ${key.kind}` },
          };
        }

        host.log.bindKeyRing(sql);

        const nowMs = clock.now();
        const installationID = crypto.randomUUID();

        sql.run(
          'INSERT INTO core_installation (singleton, installation_id, created_at_ms, activated_at_ms) VALUES (1, ?, ?, ?)',
          installationID,
          nowMs,
          nowMs,
        );

        const created = actors.map((actor) =>
          writeActor(sql, { actorID: crypto.randomUUID(), role: actor.role }, nowMs),
        );

        const synced = host.log.syncProjections(sql);

        if (synced.kind !== 'synced') {
          return {
            kind: 'roll-back',
            value: {
              kind: 'refused',
              reason: 'migrate',
              detail: describeSyncFailure(synced),
            },
          };
        }

        return { kind: 'commit', value: { kind: 'installed', installationID, actors: created } };
      },
    );
  } catch (error) {
    return { kind: 'refused', reason: 'migrate', detail: describeError(error) };
  }

  if (migrated.kind === 'refused') {
    return {
      kind: 'refused',
      reason: 'migrate',
      detail: `${migrated.owner}: ${migrated.reason}: ${migrated.detail}`,
    };
  }

  return migrated.value;
}

const ROLE_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;

function findRoleIssue(actors: readonly { readonly role: string }[]): string | null {
  const bad = actors.find(
    (actor) =>
      typeof actor.role !== 'string' || !ROLE_NAME.test(actor.role) || actor.role === 'system',
  );

  if (bad !== undefined) {
    return `give each actor a lowercase role other than system, not ${JSON.stringify(bad.role)}`;
  }

  if (!actors.some((actor) => actor.role === 'owner')) {
    return 'install at least one actor with the role owner';
  }

  return null;
}

export function writeActor(sql: Sql, actor: Actor, nowMs: number): Actor {
  sql.run(
    'INSERT INTO core_actors (actor_id, role, created_at_ms) VALUES (?, ?, ?)',
    actor.actorID,
    actor.role,
    nowMs,
  );

  return Object.freeze({ actorID: actor.actorID, role: actor.role });
}
