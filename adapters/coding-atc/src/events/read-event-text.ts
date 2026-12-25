import type { ATCFleet } from '../call/connect-atc.ts';
import { runATCCall } from '../call/run-atc-call.ts';
import type { Reply, TrailEvent } from '../types.ts';

// The whole text of a note or an answer. The trail holds a preview alone. When atc cut the text that it
// keeps, or can't read it, this is the preview with a last line that says so. A refused key is no
// answer about the text, so the event is read again under the next key.
export async function readEventText(
  atc: ATCFleet,
  event: TrailEvent,
  signal: AbortSignal,
): Promise<Reply<string>> {
  const read =
    event.kind === 'note'
      ? await runATCCall(() => atc.note.get({ note: event.note ?? event.cursor }, { signal }), {
          procedure: 'note.get',
          isKeyed: false,
        })
      : await runATCCall(
          () => atc.answer.get({ answer: event.answer ?? event.cursor }, { signal }),
          { procedure: 'answer.get', isKeyed: false },
        );

  signal.throwIfAborted();

  if (read.kind === 'key-refused') {
    return read;
  }

  const text =
    read.kind === 'ok' && read.value.complete
      ? read.value.text
      : `${event.detail ?? ''}\n[the coding service cut this text]`;

  return { kind: 'ok', value: text };
}
