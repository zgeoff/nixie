import { parseLogLine } from './parse-log-line.ts';
import type { LogLine } from './parse-log-line.ts';

export interface MailState {
  // how the mailbox last did since the container started, or null when no line says
  readonly health: string | null;
  readonly failedReads: number;
}

// A failure reason can quote mail, so only known states and event names leave the log.
export function pickMailRefusal(
  logText: string,
  sinceMs: number,
): { readonly state: MailState; readonly refusal: string | null } {
  const lines = logText.split('\n').flatMap((line) => parseLogLine(line) ?? []);

  // nixie writes a line only when the health changes, so the last one can be older than the time
  const reported =
    lines.findLast((line) => line.event === 'trigger_source.health' && line.source === 'mail')
      ?.health ?? null;

  const health =
    reported === 'running' || reported === 'unhealthy' || reported === 'stopped' ? reported : null;

  const failed = collectFailures(lines, sinceMs);
  const state = { health, failedReads: failed.length };

  if (failed.length > 0) {
    const events = [...new Set(failed.map((line) => line.event))].join(', ');

    return {
      state,
      refusal: `${String(failed.length)} mailbox failure(s) in the check window or still unresolved: ${events}`,
    };
  }

  if (health !== 'running') {
    return {
      state,
      refusal: `the mailbox reports ${health ?? 'no health'} since the container started, not running`,
    };
  }

  return { state, refusal: null };
}

// nixie reads on past a mail that it can't read, and that mail counts as a failed read too.
const FAILED_EVENTS: ReadonlySet<string> = new Set(['mail.host_read_failed', 'mail.unreadable']);

// A read that fails inside nixie, such as on its own store, shows only as a failure of the worker.
const WORKER_EVENTS: ReadonlySet<string> = new Set([
  'kernel.worker_failed',
  'kernel.worker_recovered',
]);

// The host and worker log separately without a shared round ID. Limit pairing to nearby lines.
const MAX_PAIR_DELAY_MS = 1000;

function collectFailures(lines: readonly LogLine[], sinceMs: number): readonly LogLine[] {
  const isSince = (line: LogLine) => Date.parse(line.time ?? '') >= sinceMs;

  const rounds = lines.filter(
    (line) =>
      FAILED_EVENTS.has(line.event) ||
      (line.worker === 'mail.poll' && WORKER_EVENTS.has(line.event)),
  );

  const lastWorker = rounds.findLast((line) => WORKER_EVENTS.has(line.event));

  return rounds.filter((line, index) => {
    if (FAILED_EVENTS.has(line.event)) {
      return isSince(line);
    }

    if (line.event !== 'kernel.worker_failed' || (!isSince(line) && line !== lastWorker)) {
      return false;
    }

    // A host error fails its worker round. An unreadable message lets the round continue.
    const previous = rounds[index - 1];

    if (previous?.event !== 'mail.host_read_failed' || !isSince(previous)) {
      return true;
    }

    const delayMs = Date.parse(line.time ?? '') - Date.parse(previous.time ?? '');

    return !(delayMs >= 0 && delayMs <= MAX_PAIR_DELAY_MS);
  });
}
