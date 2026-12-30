import { serviceUseMark } from '@heynixie/kernel';
import type { Scope, ServiceUse, WiredRead, WiredTx, WriteTx } from '@heynixie/kernel';
import type {
  CancelTimer,
  Due,
  DueResult,
  ImportedTiming,
  NextTime,
  PassedQuery,
  PassedTime,
  PostponeRefusal,
  PostponeResult,
  RepeatDraft,
  SavedTiming,
  SetTimer,
  SkipResult,
  TimerDraft,
  Timers,
} from '../types.ts';
import { TIMERS_SERVICE, attachKey } from './attach-key.ts';
import type { Attachable } from './attach-key.ts';

// A feature's own times. Each key is the feature's own: another feature's same key is another timer.
export interface FeatureTimers {
  readonly readUpgradeTiming: (wired: WiredRead, key: string) => Promise<SavedTiming | null>;
  readonly importTiming: (wired: WiredTx, draft: Omit<ImportedTiming, 'topic'>) => Promise<void>;
  readonly at: (wired: WiredTx, timer: Omit<TimerDraft, 'topic'>) => Promise<SetTimer>;
  readonly cancel: (wired: WiredTx, key: string) => Promise<CancelTimer>;
  readonly repeat: (wired: WiredTx, repeat: Omit<RepeatDraft, 'topic'>) => Promise<NextTime>;
  readonly skip: (wired: WiredTx, key: string) => Promise<SkipResult>;
  readonly postpone: (wired: WiredTx, key: string, untilMs: number) => Promise<PostponeResult>;
  readonly checkPostpone: (
    wired: WiredRead,
    key: string,
    untilMs: number,
  ) => Promise<PostponeRefusal | null>;
  readonly isSameSchedule: (
    wired: WiredRead,
    key: string,
    schedule: RepeatDraft['schedule'],
  ) => Promise<boolean>;
  readonly readNext: (wired: WiredRead, key: string, count: number) => Promise<readonly number[]>;

  // The feature's times that came late or passed, the newest first, 200 at most.
  readonly readPassed: (
    wired: WiredRead,
    query: Omit<PassedQuery, 'topic'>,
  ) => Promise<readonly PassedTime[]>;
}

// The time has come, under the feature's own key.
export type DueTime = Omit<Due, 'topic'>;

// Runs as the feature, in the transaction that marks the time as come. A throw undoes its writes,
// and the time is tried again later.
type OnDue<S extends Scope> = (tx: WriteTx<S>, due: DueTime) => Promise<DueResult | void>;

export interface TimerUseOptions<S extends Scope> {
  readonly onDue: OnDue<S>;
}

type TimerBinding<S extends Scope> = Parameters<
  ServiceUse<string, S>[typeof serviceUseMark]['bind']
>[0];

export type TimerUse<S extends Scope> = FeatureTimers &
  ServiceUse<typeof TIMERS_SERVICE, S> &
  Attachable;

// Times a feature sets, and what it does when one comes. One for each feature: tell times apart by
// their keys.
export function createTimerUse<S extends Scope>(options: TimerUseOptions<S>): TimerUse<S> {
  const installed: { binding: TimerBinding<S> | null; ports: Timers | null } = {
    binding: null,
    ports: null,
  };

  const getInstalled = () => {
    if (installed.binding === null || installed.ports === null) {
      throw new Error('these timers are not installed: turn on timers.create() in the plan');
    }

    return { binding: installed.binding, topic: installed.binding.feature, ports: installed.ports };
  };

  const toKey = (key: string) => `${getInstalled().topic}/${key}`;

  return {
    service: TIMERS_SERVICE,
    readUpgradeTiming: (wired, key) => getInstalled().ports.readUpgradeTiming(wired, toKey(key)),
    importTiming: (wired, draft) =>
      getInstalled().ports.importTiming(wired, {
        ...draft,
        key: toKey(draft.key),
        topic: getInstalled().topic,
      }),
    at: (wired, draft) =>
      getInstalled().ports.at(wired, {
        ...draft,
        key: toKey(draft.key),
        topic: getInstalled().topic,
      }),
    cancel: (wired, key) => getInstalled().ports.cancel(wired, toKey(key)),
    repeat: (wired, draft) =>
      getInstalled().ports.repeat(wired, {
        ...draft,
        key: toKey(draft.key),
        topic: getInstalled().topic,
      }),
    skip: (wired, key) => getInstalled().ports.skip(wired, toKey(key)),
    postpone: (wired, key, untilMs) => getInstalled().ports.postpone(wired, toKey(key), untilMs),
    checkPostpone: (wired, key, untilMs) =>
      getInstalled().ports.checkPostpone(wired, toKey(key), untilMs),
    isSameSchedule: (wired, key, schedule) =>
      getInstalled().ports.isSameSchedule(wired, toKey(key), schedule),
    readNext: (wired, key, count) => getInstalled().ports.readNext(wired, toKey(key), count),
    readPassed: async (wired, query) => {
      const topic = getInstalled().topic;

      const passed = await getInstalled().ports.readPassed(wired, {
        topic,
        sinceMs: query.sinceMs,
        keyPrefix: toKey(query.keyPrefix ?? ''),
      });

      return passed.map((time) => ({
        key: time.key.slice(topic.length + 1),
        dueAtMs: time.dueAtMs,
        cameAtMs: time.cameAtMs,
        missed: time.missed,
        reason: time.reason,
      }));
    },
    [serviceUseMark]: {
      bind: (binding) => {
        installed.binding = binding;

        return () => {
          installed.binding = null;
        };
      },
    },
    [attachKey]: {
      handler: (wired, due) => {
        const use = getInstalled();
        const key = due.key.slice(use.topic.length + 1);

        return use.binding.runPort(wired, async (tx): Promise<DueResult> => {
          const result = await options.onDue(tx, {
            key,
            dueAtMs: due.dueAtMs,
            attempt: due.attempt,
            payload: due.payload,
            subjects: due.subjects,
            missed: due.missed,
          });

          return result ?? { kind: 'done' };
        });
      },
      attach: (ports) => {
        installed.ports = ports;

        return () => {
          installed.ports = null;
        };
      },
    },
  };
}
