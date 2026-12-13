import { z } from 'zod';
import { parseDuration } from './parse-duration';

export function buildDurationSchema(fallback?: string) {
  const input = fallback === undefined ? z.string() : z.string().default(fallback);

  return input.transform((text, issues) => {
    const durationMs = parseDuration(text);

    if (durationMs === null) {
      issues.addIssue({ code: 'custom', message: 'a duration such as 500ms, 5s, 10m or 24h' });

      return z.NEVER;
    }

    return durationMs;
  });
}
