import { join } from 'node:path';
import type { JsonValue } from '@heynixie/kernel';
import { z } from 'zod';

// Holds shapes.txt, and one numbered folder for each saved store.
export const SAVED_STORES_FOLDER = join(import.meta.dir, '../../../saved-stores');

export const SAVED_FILES = {
  shapes: 'shapes.txt',
  pendingShapes: '.shapes.partial',
  store: 'store.db.gz',
  reads: 'reads.json',
} as const;

// A saved store holds invented text only, so its key is no secret.
export const STORY_ROOT_KEY = Uint8Array.from({ length: 32 }, (_, index) => index + 1);

// A word that only the story's texts hold, so none of them reaches a line of the log unseen.
export const STORY_MARK = 'marrowfat-9417';
export const STORY_START_MS = Date.parse('2026-03-02T09:00:00Z');

// The pages of the made-up web that the assistant's computer opens.
export const STORY_SITE = 'https://orchard.example/orders';
export const STORY_SIGN_UP = 'https://orchard.example/join';

// A checkout that thanks the buyer, and one that goes on asking for the card.
export const STORY_CHECKOUT = 'https://orchard.example/checkout';
export const STORY_STUCK_CHECKOUT = 'https://orchard.example/till';
export const HOUR_MS = 60 * 60 * 1000;

// How long the conversation sits idle before nixie wakes the assistant. It is longer than any part
// waits by accident, so only a part that waits for it sees a wake.
export const IDLE_WAKE_MS = 72 * HOUR_MS;
export const JSON_VALUE: z.ZodType<JsonValue> = z.json();
