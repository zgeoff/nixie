import { done, refuse } from '@heynixie/kernel';
import type { WriteTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { writePage } from '../pages/write-page.ts';
import type { WebScope } from '../types.ts';
import type { FetchIntent } from './fetch-intent.ts';
import type { FetchOutput } from './fetch-output.ts';
import { pickPageView } from './pick-page-view.ts';
import type { FetchResult } from './pick-page-view.ts';
import type { FetchDeps, FetchEnd } from './types.ts';

// Keeps what came, unless the transcript that asked for it ended while the page was out.
export async function writeFetchEnd(
  deps: Pick<FetchDeps, 'files' | 'readTranscript' | 'settings'>,
  tx: WriteTx<WebScope>,
  intent: FetchIntent,
  end: FetchEnd,
): Promise<FetchResult> {
  if (end.kind === 'page' || end.kind === 'picture' || end.kind === 'file') {
    const transcript = await deps.readTranscript(tx.wired, { cause: intent.cause });

    if (transcript?.id !== intent.transcriptID) {
      return refuse({
        kind: 'failed',
        reason: 'the session ended while the page was fetched, so fetch the page again by its URL',
      });
    }
  }

  return match(end)
    .returnType<Promise<FetchResult>>()
    .with({ kind: 'page' }, async (read) => {
      const stored = await writePage(tx, deps.settings, intent.transcriptID, read.page);

      return pickPageView(stored, intent.view, false);
    })
    .with({ kind: 'picture' }, { kind: 'file' }, async (download) => {
      const owner = { type: 'kernel.action', id: intent.actionID };

      // Leave the staged bytes for file cleanup if the action can no longer own them.
      const isErased = await tx.readIsErased(owner);

      if (isErased) {
        return done(buildBareOutput(download));
      }

      const file = await deps.files.save(tx.wired, download.staged, {
        madeWith: owner,
        isListed: false,
      });

      return done({
        ...buildBareOutput(download),
        ...(download.kind === 'picture'
          ? { picture: { fileID: file.id, width: download.width, height: download.height } }
          : { file: file.id }),
      });
    })
    .with({ kind: 'bare' }, (bare) => Promise.resolve(done(buildBareOutput(bare))))
    .otherwise((fault) => Promise.resolve(refuse(fault)));
}

function buildBareOutput(
  reply: Pick<
    Extract<FetchEnd, { kind: 'bare' }>,
    'blocked' | 'contentType' | 'isTruncated' | 'status' | 'url'
  >,
): FetchOutput {
  return {
    url: reply.url,
    status: reply.status,
    contentType: reply.contentType,
    pageID: null,
    part: null,
    parts: 0,
    text: null,
    isTruncated: reply.isTruncated,
    isCached: false,
    blocked: reply.blocked,
  };
}
