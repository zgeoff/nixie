import { SendRefusedError } from '@heynixie/kernel';
import type { GoogleLine } from '../sends/types.ts';
import type { AskedReply } from '../wire/make-ask-google.ts';
import { toRefusedError } from '../wire/to-refused-error.ts';
import { readEvent } from './read-event.ts';
import type { CalendarEvent, EventPlace } from './types.ts';

// What a look at the event comes to: it stands as asked already, or a write has to go out.
export type EventStep<End> =
  | { readonly kind: 'end'; readonly end: End }
  | {
      readonly kind: 'write';
      readonly write: () => Promise<AskedReply>;
      readonly finish: (reply: Extract<AskedReply, { kind: 'ok' }>) => End;

      // A refusal that means the event stands as asked.
      readonly finishRefused?: (status: number) => End | null;
    };

const MOST_LOOKS = 3;

// Reads the event, then writes on the very version that was read. When the event changed in between,
// it starts again from the read. event is null once Google no longer has it.
export async function runOnLatestEvent<End>(
  line: Pick<GoogleLine, 'address' | 'ask'>,
  place: EventPlace,
  look: (event: CalendarEvent | null) => EventStep<End> | Promise<EventStep<End>>,
): Promise<End> {
  for (let count = 0; count < MOST_LOOKS; count += 1) {
    const event = await readEvent(line, place);
    const step = await look(event);

    if (step.kind === 'end') {
      return step.end;
    }

    const reply = await step.write();

    if (reply.kind === 'ok') {
      return step.finish(reply);
    }

    const end = step.finishRefused?.(reply.status) ?? null;

    if (end !== null) {
      return end;
    }

    if (reply.status !== 412) {
      throw toRefusedError(reply);
    }
  }

  throw new SendRefusedError('The event kept changing while nixie wrote to it.', {
    changed: 'nothing',
    canClear: true,
  });
}
