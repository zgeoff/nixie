import type { WirePreview } from '@heynixie/contract';
import type { WriteUpdate } from '@heynixie/model-loop';
import { toWirePreview } from './to-wire-preview.ts';

export interface PreviewRelay {
  // The loop's update subscriber. While no writer is connected, updates go nowhere: a preview is
  // never replayed, because the event log is the record.
  readonly writeUpdate: WriteUpdate;

  // Sends each later conversation update to the writer, such as the served transport's.
  readonly connect: (writePreview: (preview: WirePreview) => void) => void;
}

// The loop starts with the host, before the server that carries its previews opens, so the start
// hands the loop this relay and connects the transport once it serves.
export function makePreviewRelay(): PreviewRelay {
  let writer: ((preview: WirePreview) => void) | null = null;

  return {
    writeUpdate: (update) => {
      if (writer === null) {
        return;
      }

      const preview = toWirePreview(update);

      if (preview !== null) {
        writer(preview);
      }
    },
    connect: (writePreview) => {
      writer = writePreview;
    },
  };
}
