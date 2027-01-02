import { parseStored } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';

const storedKeys = z.object({ keyRef: z.string(), publicKey: z.string() });
const storedOn = z.object({ sessionID: z.string() });
const storedOff = z.object({ why: z.enum(['replaced', 'session-ended', 'gone', 'requested']) });

const storedCover = z.object({
  type: z.string(),
  id: z.string(),
  sinceMs: z.int(),

  // Left out for an item whose words never changed while it waited.
  rewordedAtMs: z.int().optional(),
  isNew: z.boolean(),
});

const storedDecided = z.object({
  level: z.enum(['silent', 'alert']),
  isUrgent: z.boolean(),
  count: z.int().nonnegative(),
  covers: z.array(storedCover),
  browserIDs: z.array(z.string()),
});

// Since when an alert is held, or null once it has nothing left to tell of.
const storedHeld = z.object({ sinceMs: z.int().nullable() });

const storedRing = z.object({
  link: z.string(),
  endsAtMs: z.int(),
  cause: z.object({ type: z.string(), id: z.string() }),
  browserIDs: z.array(z.string()),
});

// The words are sealed in the event's payload.
const storedMessage = z.object({
  isUrgent: z.boolean(),
  link: z.string(),
  browserIDs: z.array(z.string()),
});

const storedDeferred = z.object({ browserID: z.string(), triesLeft: z.int().positive() });

const storedPushed = z.object({
  browserID: z.string(),
  outcome: z.enum(['sent', 'failed', 'held', 'nothing', 'gone', 'off', 'refused']),

  // The count that the browser got, or null when it got none.
  toldCount: z.int().nonnegative().nullable(),
  covers: z.array(storedCover).optional(),
});

export const NOTIFICATION_KINDS = [
  'notifications.keys-made',
  'notifications.turned-on',
  'notifications.registered-again',
  'notifications.turned-off',
  'notifications.decided',
  'notifications.held',
  'notifications.ring-asked',
  'notifications.message-asked',
  'notifications.message-deferred',
  'notifications.pushed',
  'notifications.waiting-changed',
] as const;

export type NotificationClear =
  | { readonly kind: 'notifications.keys-made'; readonly clear: z.infer<typeof storedKeys> }
  | { readonly kind: 'notifications.turned-on'; readonly clear: z.infer<typeof storedOn> }
  | { readonly kind: 'notifications.registered-again' }
  | { readonly kind: 'notifications.waiting-changed' }
  | { readonly kind: 'notifications.turned-off'; readonly clear: z.infer<typeof storedOff> }
  | { readonly kind: 'notifications.decided'; readonly clear: z.infer<typeof storedDecided> }
  | { readonly kind: 'notifications.held'; readonly clear: z.infer<typeof storedHeld> }
  | { readonly kind: 'notifications.ring-asked'; readonly clear: z.infer<typeof storedRing> }
  | { readonly kind: 'notifications.message-asked'; readonly clear: z.infer<typeof storedMessage> }
  | {
      readonly kind: 'notifications.message-deferred';
      readonly clear: z.infer<typeof storedDeferred>;
    }
  | { readonly kind: 'notifications.pushed'; readonly clear: z.infer<typeof storedPushed> };

// The one reader of each event of the feature, and what its writers must fit.
export function parseNotificationEvent(kind: string, clear: JsonObject): NotificationClear {
  return match(kind)
    .returnType<NotificationClear>()
    .with('notifications.keys-made', (named) => ({
      kind: named,
      clear: parseStored(named, storedKeys, clear),
    }))
    .with('notifications.turned-on', (named) => ({
      kind: named,
      clear: parseStored(named, storedOn, clear),
    }))
    .with('notifications.registered-again', (named) => ({ kind: named }))
    .with('notifications.waiting-changed', (named) => ({ kind: named }))
    .with('notifications.turned-off', (named) => ({
      kind: named,
      clear: parseStored(named, storedOff, clear),
    }))
    .with('notifications.decided', (named) => ({
      kind: named,
      clear: parseStored(named, storedDecided, clear),
    }))
    .with('notifications.held', (named) => ({
      kind: named,
      clear: parseStored(named, storedHeld, clear),
    }))
    .with('notifications.ring-asked', (named) => ({
      kind: named,
      clear: parseStored(named, storedRing, clear),
    }))
    .with('notifications.message-asked', (named) => ({
      kind: named,
      clear: parseStored(named, storedMessage, clear),
    }))
    .with('notifications.message-deferred', (named) => ({
      kind: named,
      clear: parseStored(named, storedDeferred, clear),
    }))
    .with('notifications.pushed', (named) => ({
      kind: named,
      clear: parseStored(named, storedPushed, clear),
    }))
    .otherwise(() => {
      throw new Error(`${kind} is not a notifications event kind`);
    });
}

const noticeCovers = z.object({
  planned: z.array(storedCover),
  delivered: z.record(z.string(), z.array(storedCover)),
});

export function parseCovers(text: string): z.infer<typeof noticeCovers> {
  return noticeCovers.parse(JSON.parse(text));
}
