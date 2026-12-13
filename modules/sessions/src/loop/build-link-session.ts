import type { LogRecord } from '@heynixie/log/records';
import { modelTranscriptOpenedCodec } from '@heynixie/models';
import type { SilentEnd, ToolSession } from '@heynixie/tools/definition';

export interface LinkSessionSource {
  // the step's records, which grow as the step writes, so an opening the step writes counts
  readonly records: readonly LogRecord[];

  // the key of a call before any opening, such as the step's run ID
  readonly fallbackKey: string;
  readonly invalidatedThrough: number;
  readonly drawPreviewBytes: number;
  readonly endSilently: () => SilentEnd;
}

// The web tools number links per session, and a loop step's session is the transcript the model
// reads, so the key follows the newest opening when each call reads it. The step picks the images
// of each request itself, so the session grants every image and every hold a tool asks for.
export function buildLinkSession(source: LinkSessionSource): ToolSession {
  return {
    get key() {
      return pickOpeningKey(source.records) ?? source.fallbackKey;
    },
    invalidatedThrough: source.invalidatedThrough,
    endSilently: source.endSilently,
    reserveImages: () => true,

    // A new preview can displace older images up to the full limit of one request.
    drawPreviewBytes: source.drawPreviewBytes,
    holdImageRoom: () => true,
    releaseImageRoom: () => {},
  };
}

function pickOpeningKey(records: readonly LogRecord[]): string | null {
  const opening = records.findLast((record) => record.kind === modelTranscriptOpenedCodec.kind);

  return opening === undefined ? null : `opening-${String(opening.sequence)}`;
}
