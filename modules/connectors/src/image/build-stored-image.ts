import type { Clock } from '@heynixie/clock';
import { createShortID } from '@heynixie/db/database';
import type { WriteTransaction } from '@heynixie/log/records';
import { ToolResultRefusedError } from '@heynixie/tools/definition';
import type { ToolRun } from '@heynixie/tools/definition';
import { getPageSession } from '../utils/get-page-session';
import { probeSessionEnded } from '../web/probe-session-ended';
import type { StoredPng } from './convert-to-png';
import { formatImageSize } from './image-size';
import { writeImageRow } from './write-image-row';

interface StoredImageInput {
  readonly png: Extract<StoredPng, { kind: 'png' }>;
  readonly source: 'file' | 'photo';

  // Saved previews track all their sources in device_content_copies.
  readonly sourceSequence: number | null;
}

export function buildStoredImage(clock: Pick<Clock, 'now'>, run: ToolRun, input: StoredImageInput) {
  const image = createShortID();
  const uuid = crypto.randomUUID();
  const png = input.png;
  const size = formatImageSize(png);

  return {
    image,
    size,
    storage: {
      attachments: [png.bytes],
      areAttachmentsReencoded: true as const,
      hidden: { uuids: { [image]: uuid } },
      writeBeside: async (tx: WriteTransaction, resultSequence: number) => {
        const hasEnded = await probeSessionEnded(tx, getPageSession(run));

        if (hasEnded) {
          throw new ToolResultRefusedError(
            'the session ended while the picture was imported, so the call keeps no image',
          );
        }

        await writeImageRow(tx, {
          image_id: image,
          uuid,
          sequence: resultSequence,
          position: 0,
          parent_id: null,
          source: input.source,
          source_seq: input.sourceSequence,
          is_pinned: 0,
          profile: null,
          model: null,
          media_type: 'image/png',
          size,
          byte_count: png.bytes.byteLength,
          created_at: clock.now(),
        });
      },
    },
  };
}
