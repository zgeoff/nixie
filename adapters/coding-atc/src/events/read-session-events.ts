import type { ATCFleet } from '../call/connect-atc.ts';
import type { NoteLabel, Reply, SessionEvent, TrailEvent } from '../types.ts';
import { readEventText } from './read-event-text.ts';

// What the trail says of each session, in its order. An event that names no session is left out.
export async function readSessionEvents(
  atc: ATCFleet,
  trail: readonly TrailEvent[],
  signal: AbortSignal,
): Promise<Reply<readonly SessionEvent[]>> {
  const events: SessionEvent[] = [];

  for (const event of trail) {
    if (event.session !== '') {
      const read = await readSessionEvent(atc, event, signal);

      if (read.kind !== 'ok') {
        return read;
      }

      events.push(read.value);
    }
  }

  return { kind: 'ok', value: events };
}

const NOTE_LABELS: readonly NoteLabel[] = ['progress', 'blocked', 'decision'];

async function readSessionEvent(
  atc: ATCFleet,
  event: TrailEvent,
  signal: AbortSignal,
): Promise<Reply<SessionEvent>> {
  const facts = { key: toEventKey(event), sessionID: event.session, atMs: event.at };
  const label = NOTE_LABELS.find((known) => known === event.label);

  if (event.kind === 'note' && label !== undefined) {
    const text = await readEventText(atc, event, signal);

    return text.kind === 'ok'
      ? { kind: 'ok', value: { ...facts, kind: 'note', label, text: text.value } }
      : text;
  }

  if (event.kind === 'message-answered' && event.message !== undefined) {
    const text = await readEventText(atc, event, signal);

    return text.kind === 'ok'
      ? {
          kind: 'ok',
          value: { ...facts, kind: 'answered', messageRef: event.message, text: text.value },
        }
      : text;
  }

  if (event.kind === 'message-unanswered' && event.message !== undefined) {
    const text = event.detail ?? 'unanswered';

    return { kind: 'ok', value: { ...facts, kind: 'unanswered', messageRef: event.message, text } };
  }

  return { kind: 'ok', value: { ...facts, kind: 'touched' } };
}

// It names the daemon's own place in its trail, so it stays the same whatever the gateway's merged
// cursor holds.
function toEventKey(event: TrailEvent): string {
  const origin = event.origin;

  return `${origin.daemon}.${origin.incarnation}|${origin.cursor}`;
}
