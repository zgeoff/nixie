import { parseStored } from '@heynixie/events';
import { z } from 'zod';
import type { EventLog, PayloadRead, ReadTransaction } from '../core-tier/types.ts';
import type { Actor } from '../types.ts';
import { ACTION_EDITED, ACTION_STARTED } from './constants.ts';
import type { ActionInput } from './types.ts';

const STARTED_PAYLOAD = z.object({
  input: z.unknown(),
  actor: z.object({ id: z.string(), label: z.string() }),
});

const EDITED_PAYLOAD = z.object({ input: z.unknown() });

export interface ActionEvents {
  readonly startedEventID: string;

  // the event that holds the input an approval edited the action to, or null
  readonly editedEventID: string | null;
}

interface ReadInput {
  readonly input: ActionInput;

  // who asked, as the start recorded them; null once the start's payload is gone
  readonly actor: Actor | null;
}

// The input the action ran with, as the log keeps it: an approval's edit when there was one, else
// the asked input. A forgotten input reads as erased.
export async function readActionInput(
  log: EventLog,
  tx: ReadTransaction,
  events: ActionEvents,
): Promise<ReadInput> {
  const started = await log.readPayload(tx, events.startedEventID);

  const edited =
    events.editedEventID === null ? null : await log.readPayload(tx, events.editedEventID);

  return pickActionInput(started, edited);
}

// edited: the read of the approval's edit, or null for an action no approval edited
export function pickActionInput(started: PayloadRead, edited: PayloadRead | null): ReadInput {
  if (started.kind === 'damaged') {
    return { input: { kind: 'damaged', detail: started.detail }, actor: null };
  }

  if (started.kind !== 'present') {
    return { input: { kind: 'erased' }, actor: null };
  }

  const asked = parseStored(ACTION_STARTED, STARTED_PAYLOAD, started.payload);

  if (edited === null) {
    return { input: { kind: 'present', value: asked.input }, actor: asked.actor };
  }

  if (edited.kind === 'damaged') {
    return { input: { kind: 'damaged', detail: edited.detail }, actor: asked.actor };
  }

  if (edited.kind !== 'present') {
    return { input: { kind: 'erased' }, actor: asked.actor };
  }

  const value = parseStored(ACTION_EDITED, EDITED_PAYLOAD, edited.payload).input;

  return { input: { kind: 'present', value }, actor: asked.actor };
}
