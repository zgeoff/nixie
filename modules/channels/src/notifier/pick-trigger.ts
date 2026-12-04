import { match } from 'ts-pattern';
import type { NoticeLevel } from '../types';

// A record of the log, as the notifier reads it: its kind and its plain payload.
export interface NoticeRecord {
  readonly kind: string;
  readonly payload: Readonly<Record<string, unknown>>;
}

// What a record changes about the notice.
export interface Trigger {
  readonly level: NoticeLevel;

  // whether the notice goes out through quiet hours
  readonly breaksThrough: boolean;

  // whether the record puts a new item in front of the user, as against taking one away
  readonly isNew: boolean;
}

const quietRaise = { level: 'quiet', breaksThrough: false, isNew: true } as const;
const loudRaise = { level: 'loud', breaksThrough: false, isNew: true } as const;
const loudBreakthrough = { level: 'loud', breaksThrough: true, isNew: true } as const;
const quietLower = { level: 'quiet', breaksThrough: false, isNew: false } as const;

// The trigger of a record, or null when the record changes no notice. The kinds are the proposal,
// action, spending-stop, computer hand-over and pending vault entry records that change the items that wait.
export function pickTrigger(record: NoticeRecord): Trigger | null {
  return match(record.kind)
    .with('proposals.proposed', () =>
      record.payload['kind'] === 'memory_write' || record.payload['riskClass'] === 'routine'
        ? quietRaise
        : loudRaise,
    )
    .with('proposals.returned', () => loudRaise)
    .with('action.outcome', () =>
      record.payload['status'] === 'unknown' ? loudBreakthrough : quietLower,
    )
    .with('spend.stop_tripped', () => loudBreakthrough)
    .with('computer.handover_asked', () => loudRaise)
    .with('vault.entry_unsettled', () => quietRaise)
    .with('erasure.started', () => (record.payload['kind'] === 'vault_entry' ? quietLower : null))
    .with(
      'proposals.settled',
      'proposals.deferred',
      'proposals.withdrawn',
      'proposals.proposer_left',
      'action.unknown_answered',
      'spend.stop_cleared',
      'computer.handover_closed',
      'computer.takeover_started',
      'vault.entry_ready',
      () => quietLower,
    )
    .otherwise(() => null);
}
