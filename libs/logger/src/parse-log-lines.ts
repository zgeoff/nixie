import type { LogFields } from './types.ts';

export type LogLine = LogFields & { readonly event: string };

// Every line of the log in a program's output, without the time it was written. The output's other
// lines, such as a refused setting's, are left out.
export function parseLogLines(output: string): LogLine[] {
  return output.split('\n').flatMap((text) => {
    const line = parseLine(text);

    if (line === null) {
      return [];
    }

    const { time: _, ...known } = line;

    return [known];
  });
}

function parseLine(text: string): (LogLine & { readonly time: unknown }) | null {
  if (!text.startsWith('{')) {
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(text);

    return isLogLine(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function isLogLine(value: unknown): value is LogLine & { readonly time: unknown } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'time' in value &&
    'event' in value &&
    typeof value.event === 'string'
  );
}
