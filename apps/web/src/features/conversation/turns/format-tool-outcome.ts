import { match } from 'ts-pattern';
import { formatActionRecord } from '../../../system/activity/format-action-record.ts';
import type { PlacedTool } from './types.ts';

// What one tool worked on and how it ended. The record knows how it ended since, such as once you
// answered its card, and the turn knows only how it ended then.
export function formatToolOutcome(tool: PlacedTool, isStopped: boolean): string {
  const record = tool.record;

  if (record !== null) {
    const isWaiting = record.sends.some((send) => send.outcome === 'pending');

    return isStopped && isWaiting
      ? `${record.summary?.sentence ?? tool.name} → stopped by you, unless it had already begun`
      : formatActionRecord(record, '', new Map()).what;
  }

  const outcome = match(tool.outcome)
    .with(null, () => 'running')
    .with('done', () => 'done')
    .with('asked', () => 'waits for your approval')
    .with('denied', () => 'refused by a rule')
    .with('refused', () => 'refused')
    .with('rejected', () => 'you rejected it')
    .with('withdrawn', () => 'withdrawn')
    .with('expired', () => 'nobody answered in time')
    .with('invalid', () => 'refused its input')
    .with('unreachable', () => 'not available here')
    .with('revoked', () => 'cancelled')
    .with('failed', () => 'failed')
    .with('stopped', () => 'nixie was stopping')
    .with('sending', 'sent', () => 'send started, see Activity')
    .with('diverged', () => 'did not match its earlier run')
    .with('interrupted', () => 'stopped')
    .with('gated', () => 'did not run')
    .with('over-limit', () => 'over its limit, so it did not run')
    .with('unknown', () => 'may or may not have run')
    .exhaustive();

  return `${tool.name} → ${outcome}`;
}
