import { schedulingEventKinds, timerSubjectType } from '../constants.ts';
import type { TimerCancelledPayload, Timers } from '../types.ts';
import { buildTimerSetDraft } from './build-timer-set-draft.ts';
import { readTimer } from './read-timer.ts';

// Holds no state: each call reads the timer table and appends on the transaction it is given.
export const timers: Timers = {
  at: (tx, timer) => {
    const draft = buildTimerSetDraft(timer);
    const existing = readTimer(tx, timer.key);

    if (existing?.state === 'fired') {
      return { kind: 'already-fired' };
    }

    tx.append(draft);

    return existing === undefined ? { kind: 'set' } : { kind: 'replaced' };
  },

  cancel: (tx, key) => {
    const existing = readTimer(tx, key);

    if (existing?.state !== 'pending') {
      return { kind: 'not-pending' };
    }

    tx.append({
      kind: schedulingEventKinds.cancelled,
      subject: { type: timerSubjectType, id: key },
      payload: { key, setEventID: existing.setEventID } satisfies TimerCancelledPayload,
    });

    return { kind: 'cancelled' };
  },
};
