import type { Clock } from '@heynixie/clock';
import type { Logger } from '@heynixie/logger';
import { toErrorFields } from '@heynixie/logger';
import { buildNotice } from '../notice/build-notice';
import type { PushSubscriptions } from '../subscription/create-push-subscriptions';
import type {
  NoticeLevel,
  PushNotice,
  PushResult,
  PushSender,
  PushTarget,
  StoredPushTarget,
} from '../types';
import type { LiveNotice, Window } from './pick-plan';
import { mergeWindow, pickPlan } from './pick-plan';
import type { NoticeRecord } from './pick-trigger';
import { pickTrigger } from './pick-trigger';

// What waits for the user now, read when a batch window closes.
export interface NoticeState {
  readonly count: number;
  readonly isStopStanding: boolean;
}

export interface NotifierOptions {
  readonly clock: Clock;
  readonly log: Logger;
  readonly sender: PushSender;
  readonly subscriptions: PushSubscriptions;

  // the origin that every notice links to
  readonly clientURL: string;

  // a client that showed nixie within this long holds a loud notice back
  readonly presenceMs: number;

  // one notice goes out for the triggers of each window of this length
  readonly batchMs: number;

  // the records written after the start, in order, until the signal aborts
  readonly followRecords: (signal: AbortSignal) => AsyncIterable<NoticeRecord>;
  readonly readState: () => Promise<NoticeState>;
  readonly isPresent: (withinMs: number) => boolean;

  // whether a call is live, which holds every notice back until the call ends
  readonly readIsCallLive: () => Promise<boolean>;

  // the end of the quiet hours that the time falls in, or null outside them
  readonly readQuietEndMs: (nowMs: number) => Promise<number | null>;
}

export interface Notifier {
  readonly stop: () => Promise<void>;
}

interface NotifierState {
  pending: Window | null;
  live: LiveNotice | null;

  // ends the wait of a window that a trigger which breaks through quiet hours reached
  wake: AbortController | null;

  // the open settle, or null while no window is open
  settling: Promise<void> | null;
}

// Follows the log, and sends a web push notice to every subscription when the items that wait for
// the user change. A restart forgets the open window and the notice on screen, so it sends nothing
// for a record written before the start.
export function startNotifier(options: NotifierOptions): Notifier {
  const stopped = new AbortController();

  const state: NotifierState = { pending: null, live: null, wake: null, settling: null };
  const following = runFollow(options, state, stopped.signal);

  return {
    stop: async () => {
      stopped.abort();

      await following;
      await state.settling;
    },
  };
}

async function runFollow(
  options: NotifierOptions,
  state: NotifierState,
  signal: AbortSignal,
): Promise<void> {
  try {
    for await (const record of options.followRecords(signal)) {
      const trigger = pickTrigger(record);

      if (trigger === null) {
        continue;
      }

      state.pending = mergeWindow(state.pending, trigger);

      if (state.settling === null) {
        state.settling = runSettle(options, state, signal);
      } else if (trigger.breaksThrough) {
        state.wake?.abort();
      }
    }
  } catch (error) {
    options.log('channels.follow_failed', toErrorFields(error), 'error');
  }
}

async function runSettle(
  options: NotifierOptions,
  state: NotifierState,
  signal: AbortSignal,
): Promise<void> {
  try {
    await settle(options, state, signal);
  } catch (error) {
    options.log('channels.notice_failed', toErrorFields(error), 'error');
  } finally {
    state.settling = null;
  }
}

async function settle(
  options: NotifierOptions,
  state: NotifierState,
  signal: AbortSignal,
): Promise<void> {
  await options.clock.sleep(options.batchMs, signal);

  while (state.pending !== null && !signal.aborted) {
    const window = state.pending;

    state.pending = null;

    const facts = await readFacts(options, window, state.live);

    const plan = pickPlan(facts);

    if (plan.kind === 'wait') {
      await holdWindow(options, state, signal, { window, untilMs: plan.untilMs });

      continue;
    }

    if (plan.kind === 'send') {
      const delivery = await deliver(options, signal, plan.level, state.live);

      state.live = delivery.live;

      if (delivery.isHeld) {
        const untilMs = options.clock.now() + options.batchMs;

        await holdWindow(options, state, signal, { window, untilMs });

        continue;
      }
    }

    if (state.pending !== null) {
      await options.clock.sleep(options.batchMs, signal);
    }
  }
}

async function readFacts(options: NotifierOptions, window: Window, live: LiveNotice | null) {
  const nowMs = options.clock.now();

  const state = await options.readState();

  return {
    window,
    count: state.count,
    isStopStanding: state.isStopStanding,
    live,
    isPresent: options.isPresent(options.presenceMs),
    isCallLive: await options.readIsCallLive(),
    quietEndMs: await options.readQuietEndMs(nowMs),
    nowMs,
    recheckMs: options.batchMs,
  };
}

interface Hold {
  readonly window: Window;
  readonly untilMs: number;
}

// Keeps the window for the next plan and waits until the time, or until a trigger that breaks
// through arrives.
async function holdWindow(
  options: NotifierOptions,
  state: NotifierState,
  signal: AbortSignal,
  hold: Hold,
): Promise<void> {
  // triggers that came in during the read join the window that waits
  const arrived = findPendingWindow(state);

  state.pending = arrived === null ? hold.window : mergeWindow(hold.window, arrived);

  // no wait was open to wake while the read ran, so a trigger that breaks through during it
  // plans again now, where the wait would sleep through it
  if (arrived?.breaksThrough !== true) {
    await waitUntil(options, state, signal, hold.untilMs);
  }
}

// The window that the follower opened during an await, which the compiler cannot see change.
function findPendingWindow(state: NotifierState): Window | null {
  return state.pending;
}

async function waitUntil(
  options: NotifierOptions,
  state: NotifierState,
  signal: AbortSignal,
  untilMs: number,
): Promise<void> {
  const wake = new AbortController();

  state.wake = wake;

  await options.clock.sleep(
    Math.max(0, untilMs - options.clock.now()),
    AbortSignal.any([signal, wake.signal]),
  );

  state.wake = null;
}

const maxSendTries = 3;

interface Delivery {
  // the notice that is on the user's screen after the delivery
  readonly live: LiveNotice | null;

  // a call went live before any subscription took a notice, so the window must plan again
  readonly isHeld: boolean;
}

// Sends a notice to every subscription. Each attempt, a retry included, reads what waits and
// then whether a call is live, just before it sends, so a call that went live stops the send. Returns the
// notice then on the user's screen, or the old one when no subscription took a notice.
async function deliver(
  options: NotifierOptions,
  signal: AbortSignal,
  level: NoticeLevel,
  live: LiveNotice | null,
): Promise<Delivery> {
  let targets = await options.subscriptions.read();

  let delivered: PushNotice | null = null;
  let isHeld = false;

  for (let attempt = 1; targets.length > 0 && attempt <= maxSendTries; attempt += 1) {
    const state = await options.readState();

    // read after the last await, so a call that went live during the reads still stops the send
    const isCallLive = await options.readIsCallLive();

    if (isCallLive) {
      isHeld = delivered === null;
      break;
    }

    const notice = buildNotice({
      level,
      count: state.count,
      isStopStanding: state.isStopStanding,
      clientURL: options.clientURL,
    });

    // a loud notice sends only while an item or the stop still stands
    if (level === 'loud' && notice.sentence === 'nothing') {
      break;
    }

    const results = await Promise.all(
      targets.map(async (target) => ({ target, result: await sendOne(options, target, notice) })),
    );

    if (results.some((outcome) => outcome.result.status === 'sent')) {
      delivered = notice;
    }

    await removeGone(options, results);

    const retries = results.flatMap((outcome) =>
      outcome.result.status === 'retry'
        ? [{ target: outcome.target, afterMs: outcome.result.afterMs }]
        : [],
    );

    targets = retries.map((retry) => retry.target);

    if (targets.length > 0 && attempt < maxSendTries) {
      await options.clock.sleep(Math.max(...retries.map((retry) => retry.afterMs)), signal);
    }

    if (signal.aborted) {
      break;
    }

    targets = await readStoredTargets(options, targets);
  }

  if (delivered === null) {
    return { live, isHeld };
  }

  return {
    live:
      delivered.sentence === 'nothing'
        ? null
        : { count: delivered.count, sentence: delivered.sentence },
    isHeld: false,
  };
}

async function sendOne(
  options: NotifierOptions,
  target: PushTarget,
  notice: PushNotice,
): Promise<PushResult> {
  try {
    return await options.sender.send(target, notice);
  } catch (error) {
    options.log('channels.send_failed', toErrorFields(error), 'error');

    return { status: 'failed' };
  }
}

async function removeGone(
  options: NotifierOptions,
  results: readonly { readonly target: StoredPushTarget; readonly result: PushResult }[],
): Promise<void> {
  for (const outcome of results) {
    if (outcome.result.status === 'gone') {
      await options.subscriptions.remove(outcome.target);

      options.log('channels.subscription_removed', {}, 'warn');
    }
  }
}

// The stored subscriptions of the endpoints that a retry still holds, as they are now: a device
// revoked during the wait gets no retry, and a device that subscribed again gets its new keys.
async function readStoredTargets(
  options: NotifierOptions,
  targets: readonly StoredPushTarget[],
): Promise<readonly StoredPushTarget[]> {
  const endpoints = new Set(targets.map((target) => target.endpoint));

  const stored = await options.subscriptions.read();

  return stored.filter((target) => endpoints.has(target.endpoint));
}
