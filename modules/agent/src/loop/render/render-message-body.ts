import type { PastedSpan } from '@heynixie/threads';
import type { FileMarker } from './collect-file-markers.ts';
import { renderPastedText } from './render-pasted-text.ts';

export interface MessageBody {
  readonly text: string;

  readonly pasted: readonly PastedSpan[];
  readonly blockID: string;
  readonly markers: readonly FileMarker[];
}

// A message's words, with each part that isn't the user's own in a block, then a line for each file.
export function renderMessageBody(body: MessageBody): string {
  const words = renderPastedText(body.text, body.pasted, body.blockID);
  const lines = body.markers.map((marker) => marker.line);

  return [...(words === '' && lines.length > 0 ? [] : [words]), ...lines].join('\n');
}
