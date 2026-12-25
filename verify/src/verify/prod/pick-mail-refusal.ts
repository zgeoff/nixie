import { parseLogLine } from './parse-log-line.ts';
import type { LogLine } from './parse-log-line.ts';

export interface MailState {
  // how the mailbox last did since the container started, or null when no line says
  readonly health: string | null;
  readonly failedReads: number;
}

// How the assistant's mailbox does, and why the check fails, or null when nixie reads the mailbox and
// no read failed since the time. Only the event names leave the log, because the reason of a failure
// can quote a mail.
export function pickMailRefusal(
  logText: string,
  sinceMs: number,
): { readonly state: MailState; readonly refusal: string | null } {
  const lines = logText.split('\n').flatMap((line) => parseLogLine(line) ?? []);

  // nixie writes a line only when the health changes, so the last one can be older than the time
  const health =
    lines.findLast((line) => line.event === 'trigger_source.health' && line.source === 'mail')
      ?.health ?? null;

  const failed = collectFailures(lines, sinceMs);
  const state = { health, failedReads: failed.length };

  if (failed.length > 0) {
    const events = [...new Set(failed.map((line) => line.event))].join(', ');

    return {
      state,
      refusal: `${String(failed.length)} read(s) of the mailbox failed since the check mail went, as these lines of the log say: ${events}`,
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

function collectFailures(lines: readonly LogLine[], sinceMs: number): readonly LogLine[] {
  const isSince = (line: LogLine) => Date.parse(line.time ?? '') >= sinceMs;
  const reads = lines.filter((line) => FAILED_EVENTS.has(line.event) && isSince(line));

  // nixie writes a line for the worker beside each of these, so counting both would count one twice
  if (reads.length > 0) {
    return reads;
  }

  const rounds = lines.filter(
    (line) => line.worker === 'mail.poll' && WORKER_EVENTS.has(line.event),
  );

  // a failure that repeats writes one line, so the last one still holds however old it is
  return rounds.filter(
    (line) => line.event === 'kernel.worker_failed' && (isSince(line) || line === rounds.at(-1)),
  );
}
