import type { ContractClient } from '@heynixie/contract';
import { ORPCError } from '@orpc/client';
import { ignoreRejection } from '@zgeoff/std';
import type { Clock } from '@zgeoff/std';
import { askAssertion } from '../passkey/ask-assertion';
import type { LockState, LockView } from './client-lock-context';

const pendingKey = 'nixie-pending-lock';
const changedKey = 'nixie-lock-changed';

interface LockOptions {
  readonly clock: Clock;
  readonly sessions: ContractClient['sessions'];
  readonly onCover: () => void;
  readonly onReopen: () => Promise<void>;
}

export function createClientLock(options: LockOptions) {
  const sessions = options.sessions;

  const listeners = new Set<() => void>();

  let view: LockView = { phase: 'checking', state: null, pending: false };
  let deadlineMs: number | null = null;
  let cancelTimer: (() => void) | undefined;
  let revision = 0;
  let lastActivityMs = 0;
  let stopped = false;
  let mustRefresh = false;
  let localPending: string | null = null;

  const publish = (next: LockView) => {
    if (stopped) {
      return;
    }

    const previous = view;

    view = next;

    if (next.phase !== 'open' && previous.phase === 'open') {
      mustRefresh = true;

      options.onCover();
    }

    for (const listener of listeners) {
      listener();
    }
  };

  const check = () => {
    ignoreRejection(readStatus(false), 'readStatus turns each failure into a lock state');
  };

  const cover = () => {
    revision += 1;
    cancelTimer?.();
    publish({ ...view, phase: 'checking' });
  };

  const offline = () => {
    cover();
    publish({ ...view, phase: 'offline' });

    cancelTimer = options.clock.schedule(check, 5000);
  };

  const pending = () => localPending ?? globalThis.localStorage.getItem(pendingKey);

  const apply = async (state: LockState, startMs: number, mine: number) => {
    if (mine !== revision || stopped) {
      return;
    }

    cancelTimer?.();

    if (state.locked) {
      deadlineMs = null;
      mustRefresh = true;

      publish({ phase: 'locked', state, pending: false });

      return;
    }

    deadlineMs =
      state.idleUntilMs === null ? null : startMs + state.idleUntilMs - state.serverNowMs;

    if (mustRefresh) {
      await options.onReopen();

      if (mine !== revision || stopped) {
        return;
      }

      mustRefresh = false;
    }

    if (
      pending() === state.sessionID ||
      (deadlineMs !== null && deadlineMs <= options.clock.now())
    ) {
      cover();

      cancelTimer = options.clock.schedule(check, 100);

      return;
    }

    if (deadlineMs !== null) {
      cancelTimer = options.clock.schedule(() => {
        cover();
        check();
      }, deadlineMs - options.clock.now());
    }

    publish({ phase: 'open', state, pending: false });
  };

  const readStatus = async (activity: boolean) => {
    const mine = ++revision;
    const startMs = options.clock.now();

    try {
      const state =
        activity && view.state
          ? await sessions.activity({ generation: view.state.generation })
          : await sessions.lockState();

      if (mine !== revision || stopped) {
        return;
      }

      if (pending() === state.sessionID) {
        const locked = await sessions.lock({});

        if (mine !== revision || stopped) {
          return;
        }

        localPending = null;

        globalThis.localStorage.removeItem(pendingKey);

        notify();

        await apply(locked, startMs, mine);

        return;
      }

      await apply(state, startMs, mine);
    } catch (error) {
      if (mine !== revision || stopped) {
        return;
      }

      if (
        error instanceof ORPCError &&
        (error.code === 'UNAUTHORIZED' || error.code === 'FORBIDDEN')
      ) {
        if (view.state !== null) {
          options.onCover();
          globalThis.location.replace('/');

          return;
        }

        mustRefresh = false;

        publish({ phase: 'open', state: null, pending: false });

        return;
      }

      if (error instanceof ORPCError && error.code === 'NO_PASSKEY') {
        publish({ ...view, phase: 'recovery', pending: true });

        return;
      }

      if (activity) {
        check();

        return;
      }

      if (
        view.phase === 'open' &&
        !view.pending &&
        (view.state === null || view.state.idleMs === null)
      ) {
        return;
      }

      offline();
    }
  };

  const lock = () => {
    if (view.state === null) {
      return;
    }

    localPending = view.state.sessionID;

    cover();
    publish({ ...view, pending: true });
    writeForOtherTabs(pendingKey, localPending);
    check();
  };

  const confirm = async (idleMs?: number | null) => {
    if (!view.state) {
      return;
    }

    const generation = view.state.generation;

    const challenge = await sessions.lockChallenge({
      generation,
      ...(idleMs === undefined ? {} : { idleMs }),
    });

    const proof = await askAssertion({ options: challenge });

    const assertion = proof.assertion;

    await (idleMs === undefined
      ? sessions.unlock({ generation, assertion })
      : sessions.configureLock({ generation, assertion, idleMs }));

    notify();
    check();
  };

  const resume = () => {
    if (document.visibilityState !== 'visible') {
      return;
    }

    if (
      (deadlineMs !== null && options.clock.now() >= deadlineMs) ||
      view.phase !== 'open' ||
      (view.state !== null && pending() === view.state.sessionID)
    ) {
      cover();
    }

    check();
  };

  const onActivity = (event: Event) => {
    if (!event.isTrusted || view.phase !== 'open' || deadlineMs === null || view.state === null) {
      return;
    }

    const nowMs = options.clock.now();

    if (nowMs >= deadlineMs) {
      cover();
      check();

      return;
    }

    if (nowMs - lastActivityMs < 10_000) {
      return;
    }

    lastActivityMs = nowMs;

    ignoreRejection(readStatus(true), 'readStatus turns each failure into a lock state');
  };

  const onStorage = (event: StorageEvent) => {
    if (event.key === pendingKey && event.newValue !== null) {
      cover();
      publish({ ...view, pending: true });

      cancelTimer = options.clock.schedule(check, 5000);

      return;
    }

    if (event.key === pendingKey || event.key === changedKey) {
      localPending = null;

      check();
    }
  };

  const disconnect = () => {
    if (view.phase === 'open' && view.state?.hasPasskey === true) {
      check();
    }
  };

  const start = () => {
    stopped = false;

    const lifetime = new AbortController();

    const signal = lifetime.signal;

    globalThis.addEventListener('storage', onStorage, { signal });

    globalThis.addEventListener(
      'offline',
      () => {
        if ((view.state !== null && view.state.idleMs !== null) || view.pending) {
          offline();
        }
      },
      { signal },
    );

    globalThis.addEventListener('online', resume, { signal });
    globalThis.addEventListener('pagehide', cover, { signal });
    globalThis.addEventListener('pageshow', resume, { signal });
    globalThis.addEventListener('nixie-disconnected', disconnect, { signal });
    globalThis.addEventListener('nixie-session-changed', check, { signal });
    document.addEventListener('visibilitychange', resume, { signal });

    for (const name of ['keydown', 'pointerdown', 'touchstart']) {
      document.addEventListener(name, onActivity, { capture: true, passive: true, signal });
    }

    check();

    return () => {
      stopped = true;
      revision += 1;

      lifetime.abort();
      cancelTimer?.();
    };
  };

  return {
    start,
    getSnapshot: () => view,
    isCovered: () => view.phase === 'locked' || view.pending,
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    lock,
    signOut: async () => {
      await sessions.signOut({});

      localPending = null;

      globalThis.localStorage.removeItem(pendingKey);

      notify();

      globalThis.location.replace('/');
    },
    confirm,
    check,
  };
}

function notify() {
  writeForOtherTabs(changedKey, crypto.randomUUID());
}

function writeForOtherTabs(key: string, value: string) {
  try {
    globalThis.localStorage.setItem(key, value);
  } catch {
    // with full storage, the other tabs hear of the change at their next check
  }
}
