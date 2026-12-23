import type { MemoryProjection } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import type { z } from 'zod';

interface CurrentBody<Body> {
  readonly itemID: string;
  readonly version: number;
  readonly state: 'active' | 'retired';
  readonly body: Body;
}

interface Held<Body> {
  readonly seq: number;
  readonly bodyEventID: string;

  // true once the body it holds is erased, until a later version arrives
  readonly erased: boolean;
  readonly current: CurrentBody<Body>;
}

export interface CurrentBodies<Body> {
  readonly projection: MemoryProjection;
  readonly list: () => readonly CurrentBody<Body>[];
}

// The current body and state of each item of one versioned type, held in memory after each commit
// and rebuilt by the replay at start. An erased current version drops its item, as a read of it
// answers forgotten.
export function createCurrentBodies<Body>(
  subjectType: string,
  body: z.ZodType<Body>,
): CurrentBodies<Body> {
  const held = new Map<string, Held<Body>>();

  // the state of items whose first version the replay erased before any body arrived
  const unheld = new Map<string, 'active' | 'retired'>();

  const prefix = `${subjectType}-`;

  return {
    list: () => [...held.values()].filter((entry) => !entry.erased).map((entry) => entry.current),
    projection: {
      name: `${subjectType}-current`,
      kinds: ['written', 'edited', 'retired', 'restored'].map((suffix) => `${prefix}${suffix}`),
      apply: (event) => {
        const before = held.get(event.subject.id);

        if (before !== undefined && before.seq >= event.seq) {
          return;
        }

        const version = readVersion(event.clear);
        const suffix = event.kind.slice(prefix.length);

        if (suffix === 'written' || suffix === 'edited') {
          const parsed = body.safeParse(event.data['body']);

          if (!parsed.success || version === null) {
            held.delete(event.subject.id);

            return;
          }

          const waiting = unheld.get(event.subject.id);

          unheld.delete(event.subject.id);

          held.set(event.subject.id, {
            seq: event.seq,
            bodyEventID: event.eventID,
            erased: false,
            current: {
              itemID: event.subject.id,
              version,
              state: before?.current.state ?? waiting ?? 'active',
              body: parsed.data,
            },
          });

          return;
        }

        const state = suffix === 'retired' ? 'retired' : 'active';

        if (before === undefined && unheld.has(event.subject.id)) {
          unheld.set(event.subject.id, state);
        }

        if (before !== undefined) {
          held.set(event.subject.id, {
            ...before,
            seq: event.seq,
            current: { ...before.current, state },
          });
        }
      },

      // The replay feeds an erased version to forget alone, in its place among the others. The item
      // stays, hidden, so a later version keeps the first writer and the state it had live.
      forget: (event) => {
        const before = held.get(event.subject.id);
        const isBody = /-(?:written|edited)$/u.test(event.kind);

        if (before === undefined && isBody && !unheld.has(event.subject.id)) {
          unheld.set(event.subject.id, 'active');
        }

        if (
          before !== undefined &&
          isBody &&
          (before.bodyEventID === event.eventID || event.seq > before.seq)
        ) {
          held.set(event.subject.id, {
            ...before,
            seq: Math.max(before.seq, event.seq),
            erased: true,
          });
        }
      },

      clear: () => {
        held.clear();
        unheld.clear();
      },
    },
  };
}

function readVersion(clear: Readonly<Record<string, unknown>>): number | null {
  const versions = clear['versions'];
  const version = isRecord(versions) ? versions['version'] : undefined;

  return typeof version === 'number' ? version : null;
}
