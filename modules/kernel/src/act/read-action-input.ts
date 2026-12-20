import { z } from 'zod';
import type { EventLog, ReadTransaction } from '../core-tier/types.ts';
import type { Actor } from '../types.ts';
import type { ActionInput } from './types.ts';

const STARTED_PAYLOAD = z.object({
  input: z.unknown(),
  actor: z.object({ id: z.string(), label: z.string() }),
});

const EDITED_PAYLOAD = z.object({ input: z.unknown() });

interface ActionEvents {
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
  const read = await log.readPayload(tx, events.startedEventID);

  if (read.kind === 'damaged') {
    return { input: { kind: 'damaged', detail: read.detail }, actor: null };
  }

  if (read.kind !== 'present') {
    return { input: { kind: 'erased' }, actor: null };
  }

  const started = STARTED_PAYLOAD.parse(read.payload);

  if (events.editedEventID === null) {
    return { input: { kind: 'present', value: started.input }, actor: started.actor };
  }

  const edited = await log.readPayload(tx, events.editedEventID);

  if (edited.kind === 'damaged') {
    return { input: { kind: 'damaged', detail: edited.detail }, actor: started.actor };
  }

  if (edited.kind !== 'present') {
    return { input: { kind: 'erased' }, actor: started.actor };
  }

  const value = EDITED_PAYLOAD.parse(edited.payload).input;

  return { input: { kind: 'present', value }, actor: started.actor };
}
