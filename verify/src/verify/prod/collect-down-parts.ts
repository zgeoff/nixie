import { parseLogLine } from './parse-log-line.ts';

export interface DownPart {
  readonly part: string;
  readonly reason: string;
}

// The parts of nixie that are down, each by the last line that the log holds about it. nixie writes
// one line when a part goes down and one when it comes back.
export function collectDownParts(logText: string): readonly DownPart[] {
  const down = new Map<string, string>();

  for (const line of logText.split('\n')) {
    const parsed = parseLogLine(line);

    if (parsed?.part === undefined) {
      continue;
    }

    if (parsed.event === 'health.part_ready') {
      down.delete(parsed.part);
    } else if (parsed.event === 'health.part_unready') {
      down.set(parsed.part, parsed.reason ?? 'no reason given');
    }
  }

  return [...down].map(([part, reason]) => ({ part, reason }));
}
