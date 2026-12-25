import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import type { ReminderContent } from '../types.ts';

const plainContent = z.record(z.string(), z.json());

// What a set and an edit keep, whole, so the newest of them is enough to read a reminder.
export function toStoredContent(content: ReminderContent): JsonObject {
  return plainContent.parse({ name: content.name, note: content.note, when: content.when });
}
