import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';

const jsonObject = z.record(z.string(), z.json());

// The arguments of a tool as the speech service sent them, or null when they are no JSON object.
export function parseToolInput(input: string): JsonObject | null {
  try {
    // A tool with no arguments comes as an empty text.
    const json = input === '' ? '{}' : input;
    const parsed = jsonObject.safeParse(JSON.parse(json));

    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
