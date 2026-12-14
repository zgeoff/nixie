// oxlint-disable new-cap -- oRPC names typed errors in capitals
import { queueCommitHook, withWriteTransaction } from '@heynixie/log/records';
import type { Assertion } from '../passkey/challenge-for';
import { createPasskeyChallenge } from '../passkey/create-passkey-challenge';
import { createPasskeyCheck } from '../passkey/create-passkey-check';
import { readLivePasskeys } from '../passkey/read-live-passkeys';
import { isSessionLive } from '../session/is-session-live';
import { verifySessionToken } from '../session/verify-session-token';
import type { APIContext, APITables, Identity } from '../types';
import { apiImplementer } from '../utils/api-implementer';
import { closePasskeyWindow } from '../utils/close-passkey-window';
import { readClientLock } from '../utils/read-client-lock';
import { sessionHooks } from '../utils/session-hooks';

export function createClientLockProcedures(context: APIContext) {
  const sessions = apiImplementer.sessions;

  return {
    lockState: sessions.lockState.handler(async (options) => {
      const caller = await readCaller(context, options);
      const state = await readClientLock(context.log.writer.db, caller.identityID, context.clock);
      const live = await readLivePasskeys(context.log.writer.db);

      return { ...state, hasPasskey: live.length > 0 };
    }),
    lockChallenge: sessions.lockChallenge.handler(async (options) => {
      const caller = await readCaller(context, options);
      const state = await readClientLock(context.log.writer.db, caller.identityID, context.clock);

      const input = options.input;

      if (state.generation !== input.generation || state.locked !== (input.idleMs === undefined)) {
        throw options.errors.LOCK_CHANGED();
      }

      const issued = await createPasskeyChallenge(context, {
        caller,
        binding: buildBinding(input),
      });

      if (!issued) {
        throw options.errors.NO_PASSKEY();
      }

      return { ...issued, allowCredentials: [] };
    }),
    lock: sessions.lock.handler(async (options) => {
      const caller = await readCaller(context, options);
      const result = await writeLock(context, caller, { kind: 'lock' });

      if (result.status === 'unauthorized') {
        throw options.errors.UNAUTHORIZED();
      }

      if (result.status !== 'ok') {
        throw options.errors.NO_PASSKEY();
      }

      for (const hook of sessionHooks.list()) {
        await hook.onManualLock?.(context, caller.identityID);
      }

      return result.state;
    }),
    activity: sessions.activity.handler(async (options) => {
      const caller = await readCaller(context, options);
      const result = await writeLock(context, caller, { kind: 'activity', ...options.input });

      if (result.status === 'unauthorized') {
        throw options.errors.UNAUTHORIZED();
      }

      if (result.status !== 'ok') {
        throw options.errors.LOCK_CHANGED();
      }

      return result.state;
    }),
    configureLock: sessions.configureLock.handler((options) => writeConfirmed(context, options)),
    unlock: sessions.unlock.handler((options) => writeConfirmed(context, options)),
  };
}

interface LockRequest {
  readonly context: { readonly sessionToken?: string | undefined };
  readonly errors: { readonly UNAUTHORIZED: () => Error };
}

async function readCaller(context: APIContext, request: LockRequest) {
  const caller = await verifySessionToken(context, request.context.sessionToken, 'lock');

  if (!caller || caller.scope !== 'full') {
    throw request.errors.UNAUTHORIZED();
  }

  return caller;
}

interface Proof {
  readonly generation: number;
  readonly idleMs?: number | null | undefined;
  readonly assertion: Assertion;
}

function buildBinding(input: Omit<Proof, 'assertion'>) {
  return {
    kind: 'client_lock' as const,
    operation: input.idleMs === undefined ? ('unlock' as const) : ('configure' as const),
    generation: input.generation,
    idleMs: input.idleMs ?? null,
  };
}

type Change =
  | { kind: 'lock' }
  | { kind: 'activity'; generation: number }
  | ({ kind: 'proof' } & Proof);

function writeLock(context: APIContext, caller: Identity, change: Change) {
  const identityID = caller.identityID;

  return withWriteTransaction(context.log.writer, async (tx) => {
    const db = tx.$extendTables<APITables>();

    const row = await db
      .selectFrom('identities')
      .select(['revoked_at', 'last_seen_at'])
      .where('identity_id', '=', identityID)
      .executeTakeFirst();

    if (!row || !isSessionLive(context, row)) {
      return { status: 'unauthorized' } as const;
    }

    const current = await readClientLock(tx, identityID, context.clock);

    if (!isCurrentChange(current, change)) {
      return { status: 'changed' } as const;
    }

    if (change.kind === 'proof') {
      const result = await createPasskeyCheck(context).verify(
        tx,
        caller,
        buildBinding(change),
        change.assertion,
      );

      if ('error' in result) {
        return { status: 'failed', reason: result.reason } as const;
      }
    }

    const passkey = await db
      .selectFrom('passkeys')
      .select('passkey_id')
      .where('revoked_at', 'is', null)
      .executeTakeFirst();

    if (change.kind === 'lock' && !passkey) {
      return { status: 'missing' } as const;
    }

    const serverNowMs = context.clock.now();

    if (
      change.kind !== 'lock' &&
      !current.locked &&
      current.idleUntilMs !== null &&
      current.idleUntilMs <= serverNowMs
    ) {
      return { status: 'changed' } as const;
    }

    const next = buildUpdatedLock(current, change, serverNowMs);

    const values = {
      identity_id: identityID,
      generation: next.generation,
      is_manual: next.locked ? 1 : 0,
      idle_ms: next.idleMs,
      idle_until_ms: next.idleUntilMs,
    };

    await db
      .insertInto('client_locks')
      .values(values)
      .onConflict((conflict) => conflict.column('identity_id').doUpdateSet(values))
      .execute();

    queueCommitHook(tx, () => {
      if (change.kind !== 'activity') {
        closePasskeyWindow(context, identityID);

        context.logger?.('client.lock_changed', {
          identityID,
          generation: next.generation,
          locked: next.locked,
          idleMs: next.idleMs,
        });
      }

      const deadlineMs = next.locked ? serverNowMs : next.idleUntilMs;

      context.clients.updateLock(identityID, deadlineMs);
    });

    return {
      status: 'ok',
      state: { ...next, hasPasskey: passkey !== undefined },
    } as const;
  });
}

type CurrentLock = Awaited<ReturnType<typeof readClientLock>>;

function isCurrentChange(current: CurrentLock, change: Change) {
  if (change.kind === 'lock') {
    return true;
  }

  const isUnlock = change.kind === 'proof' && change.idleMs === undefined;

  return current.generation === change.generation && current.locked === isUnlock;
}

function buildUpdatedLock(current: CurrentLock, change: Change, serverNowMs: number) {
  const idleMs =
    change.kind === 'proof' && change.idleMs !== undefined ? change.idleMs : current.idleMs;

  const locked = change.kind === 'lock';
  const idleUntilMs = locked || idleMs === null ? null : serverNowMs + idleMs;
  const generation = current.generation + (change.kind === 'activity' ? 0 : 1);

  return { sessionID: current.sessionID, generation, locked, idleMs, idleUntilMs, serverNowMs };
}

type LockFailure = Extract<Awaited<ReturnType<typeof writeLock>>, { status: 'failed' }>;

interface FailureOptions {
  data: Pick<LockFailure, 'reason'>;
}

interface ConfirmRequest extends LockRequest {
  readonly input: Proof;
  readonly errors: LockRequest['errors'] & {
    readonly LOCK_CHANGED: () => Error;
    readonly PASSKEY_FAILED: (options: FailureOptions) => Error;
  };
}

async function writeConfirmed(context: APIContext, options: ConfirmRequest) {
  const caller = await readCaller(context, options);
  const result = await writeLock(context, caller, { kind: 'proof', ...options.input });

  if (result.status === 'unauthorized') {
    throw options.errors.UNAUTHORIZED();
  }

  if (result.status === 'failed') {
    throw options.errors.PASSKEY_FAILED({ data: { reason: result.reason } });
  }

  if (result.status !== 'ok') {
    throw options.errors.LOCK_CHANGED();
  }

  return result.state;
}
