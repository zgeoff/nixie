import { SendRefusedError } from '@heynixie/kernel';
import type { ATCFleet } from '../call/connect-atc.ts';
import type { TrailEvent } from '../types.ts';

// The whole text of a note or an answer. The trail holds a preview alone. When atc cut the text that it
// keeps, or can't read it, this is the preview with a last line that says so.
export async function readEventText(
  atc: ATCFleet,
  event: TrailEvent,
  signal: AbortSignal,
): Promise<string> {
  const preview = `${event.detail ?? ''}\n[the coding service cut this text]`;

  try {
    const read =
      event.kind === 'note'
        ? await atc.note.get({ note: event.note ?? event.cursor }, { signal })
        : await atc.answer.get({ answer: event.answer ?? event.cursor }, { signal });

    return read.complete ? read.text : preview;
  } catch (error) {
    // The work ended, or nixie's network let nothing out, so the event is read again later.
    if (signal.aborted || error instanceof SendRefusedError) {
      throw error;
    }

    return preview;
  }
}
