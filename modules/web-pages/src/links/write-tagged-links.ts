import type { ActionOrigin, WriteTx } from '@heynixie/kernel';
import type { LinkedSource, ReadTranscript, WebScope, WebSettings } from '../types.ts';
import { collectLinkedParts } from './collect-linked-parts.ts';
import { writeTaggedText } from './write-tagged-text.ts';

export interface TagDeps {
  readonly readTranscript: ReadTranscript;
  readonly settings: WebSettings;
}

// Writes a tag for each link of a text that another feature shows, such as a mail's, so web.fetch opens
// it by its ID. Null when the action comes from no conversation.
export async function writeTaggedLinks(
  deps: TagDeps,
  tx: WriteTx<WebScope>,
  action: Pick<ActionOrigin, 'cause'>,
  read: LinkedSource,
): Promise<string | null> {
  const transcript = await deps.readTranscript(tx.wired, action);

  if (transcript === null) {
    return null;
  }

  const linked = await writeTaggedText(tx, collectLinkedParts(read), {
    transcriptID: transcript.id,
    pageURL: null,
    limits: deps.settings,
  });

  return linked.text;
}
