import { z } from 'zod';

const logLineSchema = z.looseObject({
  time: z.string(),
  event: z.string(),
  source: z.string().optional(),
  health: z.string().optional(),
  reason: z.string().optional(),
  message: z.string().optional(),
});

const failedEvents: ReadonlySet<string> = new Set(['mail.source_failed', 'mail.host_read_failed']);

export interface MailSourceState {
  // the mail source's last reported health since the container started, or null when it reported none
  readonly health: string | null;
  readonly failedReads: number;
}

// Reads the mail source's health and its failed reads since a time from nixie's log, and answers why
// the check fails, or null when the source runs and no read failed since then.
export function pickMailSourceRefusal(
  logText: string,
  sinceMs: number,
): { readonly state: MailSourceState; readonly refusal: string | null } {
  const lines = logText.split('\n').flatMap((line) => {
    const parsed = logLineSchema.safeParse(parseJSON(line));

    return parsed.success ? [parsed.data] : [];
  });

  const health =
    lines.findLast((line) => line.event === 'trigger_source.health' && line.source === 'mail')
      ?.health ?? null;

  const failed = lines.filter(
    (line) => failedEvents.has(line.event) && Date.parse(line.time) >= sinceMs,
  );

  const state = { health, failedReads: failed.length };

  if (failed.length > 0) {
    const reasons = [...new Set(failed.map((line) => line.reason ?? line.message ?? line.event))];

    return {
      state,
      refusal: `the mail source failed ${String(failed.length)} read(s) since the check mail was sent: ${reasons.join('; ')}`,
    };
  }

  if (health !== 'running') {
    return {
      state,
      refusal: `the mail source reports ${health ?? 'no health'} since the container started, not running`,
    };
  }

  return { state, refusal: null };
}

function parseJSON(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}
