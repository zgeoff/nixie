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
  CallResult,
  Client,
  Clock,
  Decision,
  EventLog,
  EventQuery,
  Hold,
  JsonValue,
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
import { buildClient } from './build-client.ts';
import { buildWriteTx, runSynchronously } from './build-write-tx.ts';
import type { TxScope } from './build-write-tx.ts';
import { createScrubber } from './create-scrubber.ts';
import { freezeDeep } from './freeze-deep.ts';
import { parseDecision } from './parse-decision.ts';
import { parsePlainData } from './parse-plain-data.ts';

export interface RuntimeConfig {
  readonly store: Store;
  readonly log: EventLog;
  readonly operations: OperationTable;
  readonly features: readonly AnyFeature[];
  readonly rules: ReadonlyMap<string, UntypedRule>;
  readonly clock: Clock;
  readonly installationID: string;
  readonly policyTimeoutMs: number;
  readonly stopTimeoutMs: number;
  readonly handles: HandleScope;
}

interface FailureRecord {
  readonly kind: string;
  readonly subject: Ref;
  readonly open: Readonly<Record<string, string>>;
  readonly reason: string;
}

const STOPPED: unique symbol = Symbol('stopped');
const MAX_HISTORY_LIMIT = 1000;

export function createRuntime<Ops>(config: RuntimeConfig): Running<Ops> {
  const store = config.store;
  const log = config.log;
  const operations = config.operations;
  const clock = config.clock;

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
  const transact = <T>(work: (scopeFor: (actor: Actor) => TxScope, sql: Sql) => T): T => {
    if (sealed) {
      throw new Error('the host stopped, so a pass that outlived the stop timeout cannot write');
    }

    const nowMs = clock.now();
    const erasures = { count: 0 };

    const opened = new Map<string, PayloadOpened>();

    const value = store.transaction((sql) =>
      work((actor) => ({ log, actor, nowMs, features: featureNames, opened, erasures }), sql),
    );

    if (erasures.count > 0) {
      scrubStore();
    }

    return value;
  };

  const transactAs = <T>(actor: Actor, work: (tx: WriteTx) => T): T =>
    transact((scopeFor, sql) => runSynchronously(work, buildWriteTx(sql, scopeFor(actor))));

  const scrubber = createScrubber(store, clock);
  const scrubStore = scrubber.request;

  // A crash between an erasure's commit and its scrub leaves the erased bytes on disk, so every
  // start scrubs before it admits a call.
  scrubber.request();

  const recordSafely = (actor: Actor, failure: FailureRecord) => {
    try {
      transactAs(actor, (tx) =>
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

  const askPolicy = async (call: PolicyCall<unknown>): Promise<Decision | typeof STOPPED> => {
    const rule = config.rules.get(call.operation);

    if (rule === undefined) {
      return { kind: 'deny', reason: `no policy rule allows ${call.operation}` };
    }

    const late: Decision = {
      kind: 'deny',
      reason: `the policy took longer than ${config.policyTimeoutMs} ms`,
    };

    const answered = Promise.withResolvers<Decision | typeof STOPPED>();
    const onStop = () => answered.resolve(STOPPED);
    const timer = setTimeout(() => answered.resolve(late), config.policyTimeoutMs);

    abort.signal.addEventListener('abort', onStop, { once: true });

    const startedMs = performance.now();

    void (async () => {
      try {
        const answer = await rule(call);

        // A timer cannot interrupt a rule that blocks the thread, so the deadline is checked again
        // when the rule returns.
        const tookMs = performance.now() - startedMs;
        const decision = tookMs > config.policyTimeoutMs ? late : parseDecision(answer);

        answered.resolve(decision);
      } catch (error) {
        answered.resolve({ kind: 'deny', reason: `the policy failed: ${describeError(error)}` });
      }
    })();

    try {
      return await answered.promise;
    } finally {
      clearTimeout(timer);

      abort.signal.removeEventListener('abort', onStop);
    }
  };

  const callOperation = async (
    actor: Actor,
    grant: ReadonlySet<string>,
    name: string,
    rawInput: unknown,
  ): Promise<CallResult<unknown>> => {
    if (!admitting) {
      return { kind: 'stopped' };
    }

    const owned = operations.get(name);

    if (owned === undefined || !grant.has(name)) {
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

    const decision = await askPolicy(Object.freeze({ actor, operation: name, input, nowMs }));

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
      return writeHold(actor, name, copy.input, decision.reason);
    }

    try {
      return {
        kind: 'done',
        value: transactAs(actor, (tx) => owned.operation.run(tx, input)),
      };
    } catch (error) {
      const reason = describeError(error);

      recordSafely(actor, {
        kind: CORE_KINDS.callFailed,
        subject: { type: 'operation', id: name },
        open: { operation: name },
        reason,
      });

      return { kind: 'failed', reason };
    }
  };

  const writeHold = (
    actor: Actor,
    operation: string,
    input: JsonValue,
    reason: string,
  ): CallResult<unknown> => {
    try {
      const holdID = crypto.randomUUID();

      transactAs(actor, (tx) =>
        tx.append({
          kind: CORE_KINDS.held,
          subject: { type: 'hold', id: holdID },
          open: { operation, actorRole: actor.role },
          payload: { input, reason },
        }),
      );

      return { kind: 'held', holdID, reason };
    } catch (error) {
      return { kind: 'failed', reason: describeError(error) };
    }
  };

  // Claim, run, record and erase commit together. Reading the rows and appending core.settled in one
  // synchronous transaction on the store's one writer means exactly one settlement wins.
  const settleHold = (settler: Actor, holdID: string, verdict: Verdict): Settlement => {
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
          verdict === 'reject'
            ? { kind: 'rejected' }
            : runHeld(sql, row, buildWriteTx(sql, scopeFor(row.actor)));

        const reason = readSettlementReason(settlement);

        buildWriteTx(sql, scopeFor(owner)).append({
          kind: CORE_KINDS.settled,
          subject: { type: 'hold', id: holdID },
          open: { operation: row.operation, verdict, outcome: settlement.kind },
          payload: reason === null ? {} : { reason },
        });

        // The settled hold needs neither its input nor its reason, which can quote what the actor
        // sent. The envelope keeps the operation and the actor's role.
        buildWriteTx(sql, scopeFor(owner)).erase({ eventID: row.heldEventID });

        return settlement;
      });
    } catch (error) {
      return { kind: 'failed', reason: describeError(error) };
    }
  };

  // The policy is not asked again. The savepoint rolls back a failing run's own writes while the
  // settlement still commits, so the hold settles once whatever the run does.
  const runHeld = (sql: Sql, row: HoldRow, tx: WriteTx): Settlement => {
    const owned = operations.get(row.operation);

    if (owned === undefined) {
      return { kind: 'invalid', issue: `${row.operation} is not installed` };
    }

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

    const attempt = tx.attempt((inner) => owned.operation.run(inner, parsed.input));

    return attempt.kind === 'returned'
      ? { kind: 'done', value: attempt.value }
      : { kind: 'failed', reason: attempt.error };
  };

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
              : { input: null, reason: `the held payload could not be opened: ${held.detail}` };

          return [
            Object.freeze({
              holdID: row.holdID,
              actor: row.actor,
              operation: row.operation,
              input: opened.input,
              reason: opened.reason,
              atMs: row.atMs,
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
      transaction: <T>(work: (tx: WriteTx) => T): T => transactAs(actor, work),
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
    ): Client<Pick<Ops, Grant>> => {
      const known = findActor(actor);

      if (known === null) {
        throw new Error('make a client only for an installed actor, with its own role');
      }

      const unknown = grant.find((name) => !operations.has(name));

      if (unknown !== undefined) {
        throw new Error(`the grant names ${unknown}, which no feature declares`);
      }

      const granted: ReadonlySet<string> = new Set(grant);

      return buildClient<Pick<Ops, Grant>>((name, input) =>
        admit(() => callOperation(known, granted, name, input)),
      );
    },

    // Settling is synchronous on the store's one writer, so it is never in flight when stop runs.
    settle: (actor: Actor, holdID: string, verdict: Verdict) =>
      Promise.resolve(settleHold(actor, holdID, verdict)),
    holds: readHolds,
    history: (query: EventQuery) => {
      const limit = Math.min(query.limit ?? 100, MAX_HISTORY_LIMIT);

      return store.transaction((sql) => log.read(sql, { ...query, limit }));
    },
    idle: async () => {
      do {
        const tick = Promise.withResolvers<undefined>();

        setTimeout(() => tick.resolve(undefined), 0);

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

function readSettlementReason(settlement: Settlement): string | null {
  if (settlement.kind === 'failed') {
    return settlement.reason;
  }

  if (settlement.kind === 'invalid') {
    return settlement.issue;
  }

  return null;
}

async function forgetWhenSettled(
  passes: Map<Promise<void>, string>,
  pass: Promise<void>,
): Promise<void> {
  await pass;

  passes.delete(pass);
}

async function waitForPasses(
  passes: ReadonlyMap<Promise<void>, string>,
  timeoutMs: number,
): Promise<readonly string[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timedOut = new Promise<'timed-out'>((resolve) => {
    timer = setTimeout(() => resolve('timed-out'), timeoutMs);
  });

  const settled = (async () => {
    await Promise.allSettled(passes.keys());

    return 'settled' as const;
  })();

  const result = await Promise.race([settled, timedOut]);

  clearTimeout(timer);

  return result === 'settled' ? [] : [...passes.values()];
}
