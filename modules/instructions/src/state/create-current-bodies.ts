import { UnreadableEventError } from '@heynixie/kernel';
import type { EventEnvelope, JsonObject, MemoryProjection } from '@heynixie/kernel';
import { parseVersionsClear } from '@heynixie/versions';

interface CurrentBody<Body> {
  readonly itemID: string;
  readonly version: number;
  readonly state: 'active' | 'retired';
  readonly body: Body;
}

interface Held<Body> {
  readonly seq: number;
  readonly bodyEventID: string;

  // true once the current version is erased, or can't be read, until a later version arrives
  readonly isHidden: boolean;
  readonly current: CurrentBody<Body>;
}

type ParseBody<Body> = (eventKind: string, payload: JsonObject) => Body;

export interface CurrentBodies<Body> {
  readonly projection: MemoryProjection;
  readonly list: () => readonly CurrentBody<Body>[];
}

// The current body and state of each item of one versioned type, held in memory after each commit
// and rebuilt by the replay at start. An item whose current version is erased, or can't be read, is
// left out, as a read of it answers forgotten or damaged.
export function createCurrentBodies<Body>(
  subjectType: string,
  parseBody: ParseBody<Body>,
): CurrentBodies<Body> {
  const held = new Map<string, Held<Body>>();

  // the state of items whose first version was erased or couldn't be read, before any body arrived
  const unheld = new Map<string, 'active' | 'retired'>();

  const prefix = `${subjectType}-`;

  // The item stays, hidden, so a later version keeps the state it had.
  const hideItem = (event: EventEnvelope) => {
    const before = held.get(event.subject.id);

    if (before !== undefined) {
      held.set(event.subject.id, {
        ...before,
        seq: Math.max(before.seq, event.seq),
        isHidden: true,
      });
    } else if (!unheld.has(event.subject.id)) {
      unheld.set(event.subject.id, 'active');
    }
  };

  return {
    list: () => [...held.values()].filter((entry) => !entry.isHidden).map((entry) => entry.current),
    projection: {
      name: `${subjectType}-current`,
      kinds: ['written', 'edited', 'retired', 'restored'].map((suffix) => `${prefix}${suffix}`),
      apply: (event) => {
        const before = held.get(event.subject.id);

        if (before !== undefined && before.seq >= event.seq) {
          return;
        }

        const suffix = event.kind.slice(prefix.length);

        if (suffix === 'written' || suffix === 'edited') {
          const picked = pickReadableVersion(parseBody, event);

          if (picked.kind === 'unreadable') {
            hideItem(event);

            return;
          }

          const waiting = unheld.get(event.subject.id);

          unheld.delete(event.subject.id);

          held.set(event.subject.id, {
            seq: event.seq,
            bodyEventID: event.eventID,
            isHidden: false,
            current: {
              itemID: event.subject.id,
              version: picked.version,
              state: before?.current.state ?? waiting ?? 'active',
              body: picked.body,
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

      // The replay feeds an erased version to forget alone, in its place among the others.
      forget: (event) => {
        const before = held.get(event.subject.id);
        const isBody = /-(?:written|edited)$/u.test(event.kind);

        const isCurrent =
          before === undefined || before.bodyEventID === event.eventID || event.seq > before.seq;

        if (isBody && isCurrent) {
          hideItem(event);
        }
      },

      clear: () => {
        held.clear();
        unheld.clear();
      },
    },
  };
}

type PickedVersion<Body> =
  | { readonly kind: 'read'; readonly version: number; readonly body: Body }
  | { readonly kind: 'unreadable' };

function pickReadableVersion<Body>(
  parseBody: ParseBody<Body>,
  event: Pick<EventEnvelope, 'kind' | 'clear'> & { readonly data: JsonObject },
): PickedVersion<Body> {
  try {
    return {
      kind: 'read',
      version: parseVersionsClear(event.kind, event.clear).version,
      body: parseBody(event.kind, event.data),
    };
  } catch (error) {
    if (error instanceof UnreadableEventError) {
      return { kind: 'unreadable' };
    }

    throw error;
  }
}
