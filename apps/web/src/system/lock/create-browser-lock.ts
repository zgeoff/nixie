import type { NixieClient } from '@heynixie/contract';
import { match } from 'ts-pattern';
import { isUnanswered } from '../act/is-unanswered.ts';
import { runWithinLimit } from '../act/run-within-limit.ts';
import { describeRequestError } from '../errors/describe-request-error.ts';
import { pickRetryDelay } from '../session/pick-retry-delay.ts';
import { pickSessionFailure } from '../session/pick-session-failure.ts';
import type { TabStorage } from '../unsent/types.ts';
import type { StartTimer } from '../utils/start-platform-timer.ts';
import { LOCK_KEY, PENDING_LOCK_KEY } from './constants.ts';
import { createLockTimers } from './create-lock-timers.ts';
import { parsePendingLock } from './parse-pending-lock.ts';
import type { PendingLock } from './parse-pending-lock.ts';
import { parseSharedLock } from './parse-shared-lock.ts';
import type { SharedLock } from './parse-shared-lock.ts';
import { pickLockEnd } from './pick-lock-end.ts';
import { pickNewerLock } from './pick-newer-lock.ts';
import type {
  BrowserLock,
  LockAnswer,
  LockRefusal,
  LockState,
  SubscribeToLockEvents,
} from './types.ts';

export interface BrowserLockOptions {
  readonly client: Pick<NixieClient, 'act' | 'session'>;
  readonly now: () => number;
  readonly startTimer: StartTimer;
  readonly storage: TabStorage;
  readonly subscribeToEvents: SubscribeToLockEvents;
}

// A sleeping computer stops its timers and not its clock, so the page looks at the clock this often.
const LOOK_EVERY_MS = 1000;
const INPUT_EVERY_MS = 10_000;

// A clock that jumped back by more says nothing of how long ago the last input was.
const CLOCK_SLACK_MS = 60_000;

// How long a lock you pressed keeps the page under its cover before it drops it.
const KEEPS_PAGE_MS = 2000;
const ANSWER_LIMIT_MS = 10_000;

interface OwnPendingLock extends PendingLock {
  // Whether the other tabs know of it, so its end in the storage is its end here.
  readonly isShared: boolean;

  // whether the page still waits under its cover for a quick answer
  readonly keepsPage: boolean;
  readonly isAnswered: boolean;
}

interface State {
  known: SharedLock | null;
  pending: OwnPendingLock | null;
  refusal: LockRefusal | null;
  hasLeft: boolean;

  // whether the clock jumped back, so the page can't tell when the deadline comes
  isUntimed: boolean;
  lastNowMs: number;
  checks: number;
  failures: number;
  lastInputAtMs: number;
  isInputDue: boolean;

  // the lock that the last input was for
  inputLockNumber: number | null;

  // whether nixie refused this page as locked, and has not said since how the lock stands
  isRefused: boolean;
  isRunning: boolean;
  shown: LockState;
}

// The lock of this browser, as the page follows it: the deadline that nixie gave, the input that puts
// it off, and a lock you press. Every tab shares them through the browser's storage. nixie refuses a
// locked browser whatever this page shows.
export function createBrowserLock(options: BrowserLockOptions): BrowserLock {
  const client = options.client;
  const now = options.now;
  const storage = options.storage;

  const listeners = new Set<() => void>();

  const state: State = {
    known: null,
    pending: null,
    refusal: null,
    hasLeft: false,
    isUntimed: false,
    lastNowMs: now(),
    checks: 0,
    failures: 0,
    lastInputAtMs: 0,
    isInputDue: false,
    inputLockNumber: null,
    isRefused: false,
    isRunning: false,
    shown: { kind: 'open', refusal: null },
  };

  const timers = createLockTimers(options.startTimer, () => state.isRunning);
  const startTimer = timers.start;
  const stopTimer = timers.stop;
  const handlers = { onSessionChanged: (): void => {} };

  const pickState = (): LockState => {
    const known = state.known;

    if (known === null) {
      return { kind: 'open', refusal: null };
    }

    const isOver = known.deadlineAtMs !== null && now() >= known.deadlineAtMs;

    if (known.isLocked || isOver || (state.isUntimed && known.deadlineAtMs !== null)) {
      return { kind: 'locked', isOnItsWay: state.pending !== null };
    }

    if (state.pending !== null) {
      return state.pending.keepsPage ? { kind: 'covered' } : { kind: 'locked', isOnItsWay: true };
    }

    return state.hasLeft || state.isRefused
      ? { kind: 'covered' }
      : { kind: 'open', refusal: state.refusal };
  };

  // Looks at the clock and shows what follows. A lock that fell on its own asks nixie, which may know
  // of a later input.
  const look = (): void => {
    const nowMs = now();

    if (state.lastNowMs - nowMs > CLOCK_SLACK_MS) {
      state.isUntimed = true;
    }

    state.lastNowMs = Math.max(nowMs, state.lastNowMs);

    const before = state.shown;
    const next = pickState();

    if (!isSameState(before, next)) {
      state.shown = next;

      for (const listener of listeners) {
        listener();
      }

      if (next.kind === 'locked' && before.kind !== 'locked' && state.pending === null) {
        void check();
      }
    }

    const deadlineAtMs = state.known?.deadlineAtMs ?? null;

    if (state.isRunning && deadlineAtMs !== null && next.kind !== 'locked') {
      startTimer('look', Math.min(LOOK_EVERY_MS, Math.max(deadlineAtMs - nowMs, 0)), look);
    } else {
      stopTimer('look');
    }
  };

  const learn = (known: SharedLock): void => {
    state.known = known;

    storage.write(LOCK_KEY, JSON.stringify(known));
  };

  // Takes an answer of nixie, which outweighs what the tabs worked out for themselves.
  const apply = (answer: LockAnswer, askedAtMs: number): void => {
    takeShared();

    const known = state.known;

    if (known === null) {
      return;
    }

    state.isRefused = false;

    if (answer.lockNumber < known.lockNumber) {
      look();

      return;
    }

    const leftMs = answer.locksAtMs === null ? null : answer.locksAtMs - answer.nowMs;

    // One that locks in a moment would show the page for a blink, so look again once it has.
    if (state.shown.kind === 'locked' && !answer.isLocked && isBlink(leftMs)) {
      startTimer('check', LOOK_EVERY_MS, () => void check());

      return;
    }

    const answered: SharedLock = {
      sessionID: known.sessionID,
      lockNumber: answer.lockNumber,
      isLocked: answer.isLocked,
      afterMinutes: answer.afterMinutes,

      // from when the page asked, so the page is never later than nixie
      deadlineAtMs: leftMs === null ? null : askedAtMs + leftMs,
    };

    const isOutdated = state.isUntimed || known.isLocked || known.lockNumber < answer.lockNumber;

    state.isUntimed = false;
    state.lastNowMs = now();

    const next = isOutdated ? answered : pickNewerLock(answered, known);

    learn(next);

    // only now, so another tab that sees it gone finds the lock that came of it
    if (state.pending?.isAnswered === true) {
      removePending();
    }

    look();
  };

  // This page knows of no lock until a session begins again.
  const forget = (): void => {
    state.known = null;
    state.pending = null;
    state.refusal = null;
    state.isRefused = false;

    timers.stopAll();

    look();
  };

  const endSession = (): void => {
    forget();

    handlers.onSessionChanged();
  };

  const check = async (): Promise<void> => {
    const sessionID = state.known?.sessionID;

    if (sessionID === undefined || !state.isRunning) {
      return;
    }

    state.checks += 1;

    const own = state.checks;
    const askedAtMs = now();

    stopTimer('check');

    try {
      const current = await runWithinLimit(
        options,
        { operation: 'session.current', limitMs: ANSWER_LIMIT_MS },
        () => client.session.current({}),
      );

      if (own !== state.checks || !state.isRunning) {
        return;
      }

      state.failures = 0;

      if (current.sessionID === sessionID) {
        apply(current.lock, askedAtMs);
      } else {
        endSession();
      }
    } catch (error) {
      if (own !== state.checks || !state.isRunning) {
        return;
      }

      if (pickSessionFailure(error) === 'signed-out') {
        endSession();
      } else {
        // the page may show too much or too little until nixie answers
        startTimer('check', pickRetryDelay(state.failures), () => void check());

        state.failures += 1;
      }
    }
  };

  // nixie refused this page as locked, so the page covers before it asks how the lock stands.
  const cover = (): void => {
    state.isRefused = state.known !== null;

    look();
    void check();
  };

  const removePending = (): void => {
    const shared = parsePendingLock(storage.read(PENDING_LOCK_KEY));

    // another tab may have pressed too, and its lock is still on its way
    if (shared?.clientActionID === state.pending?.clientActionID) {
      storage.remove(PENDING_LOCK_KEY);
    }

    state.pending = null;

    stopTimer('lock');
    stopTimer('keep');
  };

  const refuse = (refusal: LockRefusal): void => {
    removePending();

    state.refusal = refusal;
    void check();
    look();
  };

  // Sends the lock under one ID until nixie answers it, so it locks once.
  const sendLock = async (failures: number): Promise<void> => {
    const pending = state.pending;

    if (pending === null || !state.isRunning) {
      return;
    }

    const isStale = (): boolean =>
      state.pending?.clientActionID !== pending.clientActionID || !state.isRunning;

    const retry = (): void => {
      dropPage();
      startTimer('lock', pickRetryDelay(failures), () => void sendLock(failures + 1));
    };

    try {
      const result = await runWithinLimit(
        options,
        { operation: 'devices.lock', limitMs: ANSWER_LIMIT_MS },
        () => client.act('devices.lock', {}, { clientActionID: pending.clientActionID }),
      );

      if (isStale()) {
        return;
      }

      match(pickLockEnd(result))
        .with({ kind: 'done' }, () => {
          state.pending = { ...pending, keepsPage: false, isAnswered: true };

          look();
          void check();
        })
        .with({ kind: 'stopped' }, retry)
        .with({ kind: 'refused' }, (ended) => {
          refuse(ended.refusal);
        })
        .exhaustive();
    } catch (error) {
      if (isStale()) {
        return;
      }

      if (pickSessionFailure(error) === 'signed-out') {
        endSession();
      } else if (isUnanswered(error)) {
        retry();
      } else {
        refuse({ kind: 'other', reason: describeRequestError(error) });
      }
    }
  };

  const dropPage = (): void => {
    if (state.pending?.keepsPage === true) {
      state.pending = { ...state.pending, keepsPage: false };

      look();
    }
  };

  // Takes up how the lock stands for the other tabs.
  const takeShared = (): void => {
    const known = state.known;
    const shared = parseSharedLock(storage.read(LOCK_KEY));

    if (known !== null && shared?.sessionID === known.sessionID) {
      state.known = pickNewerLock(known, shared);
    }
  };

  // Takes up all that another tab stored.
  const readShared = (): void => {
    const known = state.known;

    if (known === null) {
      return;
    }

    takeShared();

    const pressed = parsePendingLock(storage.read(PENDING_LOCK_KEY));

    if (state.pending === null && pressed?.sessionID === known.sessionID) {
      state.pending = { ...pressed, isShared: true, keepsPage: false, isAnswered: false };
      void sendLock(0);
    } else if (state.pending?.isShared === true && pressed === null) {
      // the tab that heard nixie's answer first stored how the lock stands
      state.pending = null;

      stopTimer('lock');
      stopTimer('keep');
    }

    look();
  };

  const sendInput = async (): Promise<void> => {
    const known = state.known;
    const askedAtMs = now();

    // an input that could not go out for so long is no sign that you are there now
    const isFresh = askedAtMs - state.lastInputAtMs <= INPUT_EVERY_MS;

    if (
      known === null ||
      known.afterMinutes === null ||
      !state.isInputDue ||
      !isFresh ||
      state.inputLockNumber !== known.lockNumber ||
      state.shown.kind === 'locked'
    ) {
      state.isInputDue = false;

      return;
    }

    state.isInputDue = false;

    startTimer('input', INPUT_EVERY_MS, () => void sendInput());

    try {
      const answer = await client.session.recordInput({ lockNumber: known.lockNumber });

      if (!state.isRunning || state.known?.lockNumber !== known.lockNumber) {
        return;
      }

      if (answer === null) {
        void check();
      } else {
        const deadlineAtMs = askedAtMs + known.afterMinutes * 60_000;

        learn(pickNewerLock(state.known, { ...known, deadlineAtMs }));
        look();
      }
    } catch (error) {
      if (!state.isRunning) {
        return;
      }

      const failure = pickSessionFailure(error);

      if (failure === 'signed-out') {
        endSession();
      } else if (failure === 'locked') {
        cover();
      } else {
        state.isInputDue = true;
      }
    }
  };

  return {
    readState: () => state.shown,
    subscribe: (onChange) => {
      listeners.add(onChange);

      return () => {
        listeners.delete(onChange);
      };
    },
    start: (onSessionChanged) => {
      state.isRunning = true;
      handlers.onSessionChanged = onSessionChanged;

      const stopStorage = storage.subscribe(readShared);

      const stopEvents = options.subscribeToEvents({
        onLeave: () => {
          state.hasLeft = true;

          look();
        },
        onReturn: () => {
          state.hasLeft = false;

          readShared();
          look();
          void check();

          if (state.pending !== null && !state.pending.isAnswered) {
            void sendLock(0);
          }
        },
        onInput: () => {
          const wasLocked = state.shown.kind === 'locked';

          look();

          if (state.shown.kind === 'open') {
            state.lastInputAtMs = now();
            state.isInputDue = true;
            state.inputLockNumber = state.known?.lockNumber ?? null;

            if (!timers.isStarted('input')) {
              void sendInput();
            }
          }

          return !wasLocked && state.shown.kind === 'locked';
        },
      });

      readShared();

      if (state.pending !== null) {
        void sendLock(0);
      }

      return () => {
        state.isRunning = false;

        stopStorage();
        stopEvents();

        timers.stopAll();
      };
    },
    begin: (sessionID, answer, askedAtMs) => {
      if (state.known?.sessionID !== sessionID) {
        // in place of null, which would take no answer
        state.known = {
          sessionID,
          lockNumber: answer.lockNumber,
          isLocked: false,
          afterMinutes: null,
          deadlineAtMs: null,
        };

        state.pending = null;
        state.refusal = null;
        state.isUntimed = false;
        state.lastNowMs = now();
      }

      apply(answer, askedAtMs);
      readShared();
    },
    end: () => {
      const sessionID = state.known?.sessionID;

      // another tab may have signed in anew since, and left a lock of its own
      if (parseSharedLock(storage.read(LOCK_KEY))?.sessionID === sessionID) {
        storage.remove(LOCK_KEY);
      }

      if (parsePendingLock(storage.read(PENDING_LOCK_KEY))?.sessionID === sessionID) {
        storage.remove(PENDING_LOCK_KEY);
      }

      forget();
    },
    dismissRefusal: () => {
      state.refusal = null;

      look();
    },
    press: () => {
      const known = state.known;

      if (known === null || state.pending !== null) {
        return;
      }

      const pressed: PendingLock = {
        sessionID: known.sessionID,
        clientActionID: crypto.randomUUID(),
      };

      state.refusal = null;

      state.pending = {
        ...pressed,
        isShared: storage.write(PENDING_LOCK_KEY, JSON.stringify(pressed)),
        keepsPage: true,
        isAnswered: false,
      };

      look();
      startTimer('keep', KEEPS_PAGE_MS, dropPage);
      void sendLock(0);
    },
    check: () => {
      void check();
    },
    cover,
    settle: apply,
    readLockNumber: () => state.known?.lockNumber ?? null,
    readSessionID: () => state.known?.sessionID ?? null,
  };
}

function isSameState(first: LockState, second: LockState): boolean {
  return JSON.stringify(first) === JSON.stringify(second);
}

function isBlink(leftMs: number | null): boolean {
  return leftMs !== null && leftMs < LOOK_EVERY_MS;
}
