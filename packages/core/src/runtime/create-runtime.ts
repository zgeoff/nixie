import { describeError } from '../describe-error.ts';
import { CORE_KINDS } from '../holds/core-kinds.ts';
import { findVerdict, parseHoldRow } from '../holds/parse-hold-row.ts';
import type { HoldRow } from '../holds/parse-hold-row.ts';
import { readHeldPayload } from '../holds/read-held-payload.ts';
import type { OperationTable, OwnedOperation } from '../host/collect-operations.ts';
import type { UntypedRule } from '../host/collect-rules.ts';
import type { HandleScope } from '../host/create-handle-scope.ts';
import { getText } from '../rows/get-text.ts';
import type {
  Actor,
  AnyFeature,
  CallContext,
  CallResult,
  Client,
  Clock,
  EventLog,
  EventQuery,
  Hold,
  JsonValue,
  KeyRing,
  Parsed,
  PayloadOpened,
  PolicyCall,
  Ref,
  Running,
  Settlement,
  Shutdown,
  Sql,
  SqlRow,
  Store,
  Verdict,
  Worker,
  WriteTx,
} from '../types.ts';
import { buildCaller } from './build-caller.ts';
import type { Caller } from './build-caller.ts';
import { buildClient } from './build-client.ts';
import { buildPrepareAccess } from './build-prepare-access.ts';
import { buildWriteTx, runSynchronously } from './build-write-tx.ts';
import type { TxScope } from './build-write-tx.ts';
import { createScrubber } from './create-scrubber.ts';
import { forgetWhenSettled } from './forget-when-settled.ts';
import { freezeDeep } from './freeze-deep.ts';
import { parsePlainData } from './parse-plain-data.ts';
import { readPreparableHold } from './read-preparable-hold.ts';
import { runPolicy } from './run-policy.ts';
import { STOPPED, runPrepare } from './run-prepare.ts';
import { runSettlement } from './run-settlement.ts';
import { waitForPasses } from './wait-for-passes.ts';

export interface RuntimeConfig {
  readonly store: Store;
  readonly log: EventLog;
  readonly keyRing: KeyRing;
  readonly operations: OperationTable;
  readonly features: readonly AnyFeature[];
  readonly rules: ReadonlyMap<string, UntypedRule>;
  readonly clock: Clock;
  readonly installationID: string;
  readonly policyTimeoutMs: number;
  readonly stopTimeoutMs: number;
  readonly handles: HandleScope;
}

type ScopeFor = (actor: Actor, feature: string | null) => TxScope;

interface FailureRecord {
  readonly kind: string;
  readonly subject: Ref;
  readonly open: Readonly<Record<string, string>>;
  readonly reason: string;
}

const MAX_HISTORY_LIMIT = 1000;

export function createRuntime<Ops>(config: RuntimeConfig): Running<Ops> {
  const store = config.store;
  const log = config.log;
  const operations = config.operations;
  const clock = config.clock;
  const keyRing = config.keyRing;

  const featureNames: ReadonlySet<string> = new Set(config.features.map((feature) => feature.name));
  const abort = new AbortController();
  const inFlight = new Set<Promise<unknown>>();
  const passes = new Map<Promise<void>, string>();

  let admitting = true;

  // Set once stop has waited out the passes. A pass that outlived the timeout then cannot write,
  // so no erasure commits after the last scrub.
  let sealed = false;
  let stopping: Promise<Shutdown> | null = null;

  const admit = async <T>(work: () => Promise<T>): Promise<T> => {
    const promise = work();

    inFlight.add(promise);

    try {
      return await promise;
    } finally {
      inFlight.delete(promise);
    }
  };

  // One transaction. Each WriteTx inside it shares the erasure count, so the store is scrubbed once
  // after the commit when anything erased.
  const transact = <T>(work: (scopeFor: ScopeFor, sql: Sql) => T): T => {
    if (sealed) {
      throw new Error('the host stopped, so a pass that outlived the stop timeout cannot write');
    }

    const nowMs = clock.now();
    const erasures = { count: 0 };

    const opened = new Map<string, PayloadOpened>();

    const value = store.transaction((sql) =>
      work(
        (actor, feature) => ({
          log,
          keyRing,
          actor,
          feature,
          nowMs,
          features: featureNames,
          opened,
          erasures,
        }),
        sql,
      ),
    );

    if (erasures.count > 0) {
      scrubStore();
    }

    return value;
  };

  const transactAs = <T>(actor: Actor, feature: string | null, work: (tx: WriteTx) => T): T =>
    transact((scopeFor, sql) =>
      runSynchronously(work, buildWriteTx(sql, scopeFor(actor, feature))),
    );

  const scrubber = createScrubber(store, clock);
  const scrubStore = scrubber.request;

  // A crash between an erasure's commit and its scrub leaves the erased bytes on disk, so every
  // start scrubs before it admits a call.
  scrubber.request();

  const recordSafely = (actor: Actor, failure: FailureRecord) => {
    try {
      transactAs(actor, null, (tx) =>
        tx.append({
          kind: failure.kind,
          subject: failure.subject,
          open: failure.open,
          payload: { reason: failure.reason },
        }),
      );
    } catch (error) {
      console.error(
        `core could not record ${failure.kind} for ${failure.subject.type}/${failure.subject.id}`,
        error,
      );
    }
  };

  const readActors = (): readonly Actor[] =>
    store
      .transaction((sql) => sql.all('SELECT actor_id, role FROM core_actors ORDER BY rowid'))
      .map((row) => parseActorRow(row));

  const findActor = (actor: Actor): Actor | null => {
    if (typeof actor !== 'object' || actor === null || typeof actor.actorID !== 'string') {
      return null;
    }

    const row = store.transaction((sql) =>
      sql.get('SELECT actor_id, role FROM core_actors WHERE actor_id = ?', actor.actorID),
    );

    if (row === undefined) {
      return null;
    }

    const known = parseActorRow(row);

    return known.role === actor.role ? known : null;
  };

  const askPolicy = (call: PolicyCall<unknown>) =>
    runPolicy(config.rules.get(call.operation), call, config.policyTimeoutMs, abort.signal);

  const callOperation = async (
    caller: Caller,
    name: string,
    rawInput: unknown,
  ): Promise<CallResult<unknown>> => {
    const actor = caller.actor;

    if (!admitting) {
      return { kind: 'stopped' };
    }

    const owned = operations.get(name);

    if (owned === undefined || !caller.grant.has(name)) {
      return { kind: 'out-of-scope', operation: name };
    }

    const copy = parsePlainData(rawInput);

    if (copy.kind === 'invalid') {
      return copy;
    }

    // One parse, frozen: the policy judges the value the run gets, and neither can change it.
    const parsed = parseSafely(owned, copy.input);

    if (parsed.kind === 'invalid') {
      return parsed;
    }

    const input = freezeDeep(parsed.input);
    const nowMs = clock.now();

    const decision = await askPolicy(
      Object.freeze({ actor, operation: name, input, nowMs, context: caller.context }),
    );

    if (decision === STOPPED || !admitting) {
      return { kind: 'stopped' };
    }

    if (decision.kind === 'deny') {
      recordSafely(actor, {
        kind: CORE_KINDS.denied,
        subject: { type: 'operation', id: name },
        open: { operation: name },
        reason: decision.reason,
      });

      return { kind: 'denied', reason: decision.reason };
    }

    if (decision.kind === 'hold') {
      return writeHold(caller, name, copy.input, decision.reason);
    }

    const access = buildPrepareAccess(transactAs, actor, owned, caller.context);

    const prepared = await runPrepare(owned.operation.prepare, input, abort.signal, access);

    if (prepared === STOPPED || !admitting) {
      return { kind: 'stopped' };
    }

    // The caller gets the error, which can quote the input. The record is never erased, so it keeps
    // a fixed reason.
    if (prepared.kind === 'failed') {
      recordSafely(actor, {
        kind: CORE_KINDS.callFailed,
        subject: { type: 'operation', id: name },
        open: { operation: name },
        reason: 'the preparation failed',
      });

      return prepared;
    }

    try {
      return {
        kind: 'done',
        value: transactAs(actor, owned.feature, (tx) =>
          owned.operation.run(tx, input, prepared.value),
        ),
      };
    } catch (error) {
      recordSafely(actor, {
        kind: CORE_KINDS.callFailed,
        subject: { type: 'operation', id: name },
        open: { operation: name },
        reason: 'the run failed',
      });

      return { kind: 'failed', reason: describeError(error) };
    }
  };

  const writeHold = (
    caller: Caller,
    operation: string,
    input: JsonValue,
    reason: string,
  ): CallResult<unknown> => {
    try {
      const holdID = crypto.randomUUID();

      transactAs(caller.actor, null, (tx) =>
        tx.append({
          kind: CORE_KINDS.held,
          subject: { type: 'hold', id: holdID },
          open: { operation, actorRole: caller.actor.role },
          payload: { input, reason, context: { ...caller.context } },
        }),
      );

      return { kind: 'held', holdID, reason };
    } catch (error) {
      return { kind: 'failed', reason: describeError(error) };
    }
  };

  // Claim, run, record and erase commit together. Reading the rows and appending core.settled in one
  // synchronous transaction on the store's one writer means exactly one settlement wins.
  const settleHold = (
    settler: Actor,
    holdID: string,
    verdict: Verdict,
    prepared: unknown,
  ): Settlement => {
    if (!admitting) {
      return { kind: 'stopped' };
    }

    if (verdict !== 'approve' && verdict !== 'reject') {
      return { kind: 'invalid', issue: 'set the verdict to approve or reject' };
    }

    // A store error answers failed, so the promise settle returns never rejects.
    try {
      const owner = findActor(settler);

      if (owner === null || owner.role !== 'owner') {
        return { kind: 'not-owner' };
      }

      if (typeof holdID !== 'string') {
        return { kind: 'not-found' };
      }

      return transact((scopeFor, sql) => {
        const earlier = findVerdict(
          sql.get('SELECT verdict FROM core_settlements WHERE hold_id = ?', holdID),
        );

        if (earlier !== null) {
          return { kind: 'already-settled' as const, verdict: earlier };
        }

        const found = sql.get('SELECT * FROM core_holds WHERE hold_id = ?', holdID);

        if (found === undefined) {
          return { kind: 'not-found' as const };
        }

        const row = parseHoldRow(found);

        const settlement: Settlement =
          verdict === 'reject' ? { kind: 'rejected' } : runHeld(sql, row, scopeFor, prepared);

        buildWriteTx(sql, scopeFor(owner, null)).append({
          kind: CORE_KINDS.settled,
          subject: { type: 'hold', id: holdID },
          open: { operation: row.operation, verdict, outcome: settlement.kind },

          // The run's error can quote the input and is never erased, so only the settler gets it.
          payload: {},
        });

        // The settled hold needs neither its input nor its reason, which can quote what the actor
        // sent. The envelope keeps the operation and the actor's role.
        buildWriteTx(sql, scopeFor(owner, null)).erase({ eventID: row.heldEventID });

        return settlement;
      });
    } catch (error) {
      return { kind: 'failed', reason: describeError(error) };
    }
  };

  // The policy is not asked again. The savepoint rolls back a failing run's own writes while the
  // settlement still commits, so the hold settles once whatever the run does.
  const runHeld = (sql: Sql, row: HoldRow, scopeFor: ScopeFor, prepared: unknown): Settlement => {
    const owned = operations.get(row.operation);

    if (owned === undefined) {
      return { kind: 'invalid', issue: `${row.operation} is not installed` };
    }

    const tx = buildWriteTx(sql, scopeFor(row.actor, owned.feature));
    const held = readHeldPayload(log, sql, row.heldEventID);

    if (held.kind === 'erased') {
      return { kind: 'invalid', issue: 'the held input is no longer stored' };
    }

    if (held.kind === 'damaged') {
      return { kind: 'invalid', issue: `the held input could not be opened: ${held.detail}` };
    }

    const parsed = parseSafely(owned, held.input);

    if (parsed.kind === 'invalid') {
      return parsed;
    }

    const attempt = tx.attempt((inner) => owned.operation.run(inner, parsed.input, prepared));

    return attempt.kind === 'returned'
      ? { kind: 'done', value: attempt.value }
      : { kind: 'failed', reason: attempt.error };
  };

  // Only the owner's approval of a hold whose operation has a prepare awaits before its
  // transaction, which checks stop, the owner, the settlement and the hold again. Every other
  // settlement runs at once, in call order, so a non-owner never makes core prepare.
  const settleAfterPrepare = (settler: Actor, holdID: string, verdict: Verdict) =>
    runSettlement({
      readHold: () =>
        verdict === 'approve' &&
        typeof holdID === 'string' &&
        admitting &&
        findActor(settler)?.role === 'owner'
          ? store.transaction((sql) => readPreparableHold(sql, log, operations, holdID))
          : null,
      settle: (prepared) => settleHold(settler, holdID, verdict, prepared),
      accessFor: (hold) => buildPrepareAccess(transactAs, hold.actor, hold.owned, hold.context),
      signal: abort.signal,
    });

  const readHolds = (): readonly Hold[] =>
    store.transaction((sql) =>
      sql
        .all(
          `SELECT * FROM core_holds AS hold WHERE NOT EXISTS
             (SELECT 1 FROM core_settlements AS settled WHERE settled.hold_id = hold.hold_id)
           ORDER BY hold.at_ms, hold.hold_id`,
        )
        .map((row) => parseHoldRow(row))
        .flatMap((row) => {
          const held = readHeldPayload(log, sql, row.heldEventID);

          if (held.kind === 'erased') {
            return [];
          }

          // A damaged hold stays listed, so the owner sees it and can settle it.
          const opened =
            held.kind === 'present'
              ? held
              : {
                  input: null,
                  reason: `the held payload could not be opened: ${held.detail}`,
                  context: {},
                };

          return [
            Object.freeze({
              holdID: row.holdID,
              actor: row.actor,
              operation: row.operation,
              input: opened.input,
              reason: opened.reason,
              atMs: row.atMs,
              context: opened.context,
            }),
          ];
        }),
    );

  const runPass = (feature: AnyFeature, worker: Worker): Promise<void> => {
    const actor = Object.freeze({ actorID: `system/${feature.name}`, role: 'system' });
    const label = `${feature.name}/${worker.name}`;

    const ctx = Object.freeze({
      clock,
      signal: abort.signal,
      transaction: <T>(work: (tx: WriteTx) => T): T => transactAs(actor, feature.name, work),
    });

    const pass = (async () => {
      try {
        await worker.run(ctx);
      } catch (error) {
        recordSafely(actor, {
          kind: CORE_KINDS.workerFailed,
          subject: { type: 'worker', id: label },
          open: { worker: label },
          reason: describeError(error),
        });
      }
    })();

    passes.set(pass, label);
    void forgetWhenSettled(passes, pass);

    return pass;
  };

  // Each loop runs its first pass at start, so work that came due while nixie was stopped runs at
  // once, then awaits each pass before it sleeps, so one worker never overlaps itself.
  const loops = config.features.flatMap((feature) =>
    (feature.workers ?? []).map(async (worker) => {
      while (!abort.signal.aborted) {
        await runPass(feature, worker);

        if (abort.signal.aborted) {
          return;
        }

        await clock.sleep(worker.everyMs, abort.signal);
      }
    }),
  );

  const stop = (): Promise<Shutdown> => {
    stopping ??= (async () => {
      admitting = false;

      abort.abort();

      while (inFlight.size > 0) {
        await Promise.allSettled(inFlight);
      }

      const abandoned = await waitForPasses(passes, config.stopTimeoutMs);

      sealed = true;

      scrubber.stop();

      if (abandoned.length === 0) {
        await Promise.allSettled(loops);
      }

      const shutdown = await config.handles.close();

      return { closed: shutdown.closed, abandoned, errors: shutdown.errors };
    })();

    return stopping;
  };

  return Object.freeze({
    kind: 'running' as const,
    installationID: config.installationID,
    actors: readActors,
    client: <const Grant extends keyof Ops & string>(
      actor: Actor,
      grant: readonly Grant[],
      context: CallContext = {},
    ): Client<Pick<Ops, Grant>> => {
      const known = findActor(actor);

      if (known === null) {
        throw new Error('make a client only for an installed actor, with its own role');
      }

      const caller = buildCaller(known, grant, context, operations);

      return buildClient<Pick<Ops, Grant>>((name, input) =>
        admit(() => callOperation(caller, name, input)),
      );
    },

    settle: (actor: Actor, holdID: string, verdict: Verdict) =>
      admit(() => settleAfterPrepare(actor, holdID, verdict)),
    holds: readHolds,
    history: (query: EventQuery) => {
      const limit = Math.min(query.limit ?? 100, MAX_HISTORY_LIMIT);

      return store.transaction((sql) => log.read(sql, { ...query, limit }));
    },
    idle: async () => {
      do {
        const tick = Promise.withResolvers<undefined>();

        setTimeout(() => {
          tick.resolve(undefined);
        }, 0);

        await tick.promise;

        await Promise.allSettled(passes.keys());
      } while (passes.size > 0);
    },
    cleanup: scrubber.read,
    stop,
  });
}

function parseActorRow(row: SqlRow): Actor {
  return Object.freeze({ actorID: getText(row, 'actor_id'), role: getText(row, 'role') });
}

function parseSafely(owned: OwnedOperation, input: JsonValue): Parsed<unknown> {
  try {
    return owned.operation.parse(input);
  } catch (error) {
    return { kind: 'invalid', issue: `the input could not be read: ${describeError(error)}` };
  }
}
