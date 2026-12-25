import { z } from 'zod';

const logLine = z.looseObject({
  event: z.string(),
  time: z.string().optional(),
  level: z.string().optional(),
  part: z.string().optional(),
  reason: z.string().optional(),
  source: z.string().optional(),
  health: z.string().optional(),
  worker: z.string().optional(),
});

export type LogLine = z.infer<typeof logLine>;

// One line of nixie's log, or null for a line that is no log object, such as a stack trace of the
// runtime.
export function parseLogLine(line: string): LogLine | null {
  try {
    return logLine.safeParse(JSON.parse(line)).data ?? null;
  } catch {
    return null;
  }
}
