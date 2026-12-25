import { parseLogLine } from './parse-log-line.ts';

export interface MailState {
  // how the mailbox last did since the container started, or null when no line says
  readonly health: string | null;
  readonly failedReads: number;
}

// nixie reads on past a mail that it can't read, and that mail counts as a failed read too.
const FAILED_EVENTS: ReadonlySet<string> = new Set(['mail.host_read_failed', 'mail.unreadable']);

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

  const failed = lines.filter(
    (line) => FAILED_EVENTS.has(line.event) && Date.parse(line.time ?? '') >= sinceMs,
  );

  const state = { health, failedReads: failed.length };

  if (failed.length > 0) {
    const events = [...new Set(failed.map((line) => line.event))].join(', ');

    return {
      state,
      refusal: `nixie logged ${String(failed.length)} failed read(s) of the mailbox since the check mail went: ${events}`,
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
