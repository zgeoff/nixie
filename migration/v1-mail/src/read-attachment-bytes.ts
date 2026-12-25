import { MOST_LISTED } from '@heynixie/mail';
import type { V1Source } from '@heynixie/v1-import/extension';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { V1Mail } from './types.ts';

const attachmentRow = z.object({ sealed: z.instanceof(Uint8Array) });

// The bytes of each attachment that nixie lists of a mail, in their order, or null for one that v1 didn't keep.
export async function readAttachmentBytes(
  source: V1Source,
  mail: V1Mail,
): Promise<readonly (Uint8Array | null)[]> {
  const found: (Uint8Array | null)[] = [];

  for (const [position, attachment] of mail.attachments.slice(0, MOST_LISTED).entries()) {
    if (!attachment.isStored) {
      found.push(null);
      continue;
    }

    const stored = source.get(
      'SELECT sealed FROM record_attachments WHERE sequence = ? AND position = ?',
      mail.sequence,
      position,
    );

    // A row that is gone reads as one with no bytes, so the damage names its column.
    const row = attachmentRow.parse(stored ?? {});

    // v1 binds an attachment to its record's key and its place in the list.
    const opened = await source.openSealed(
      mail.keyID,
      row.sealed,
      `${mail.keyID}#${String(position)}`,
    );

    invariant(
      opened.kind === 'open',
      () => `attachment ${String(position)} of ${mail.shortID} opens`,
    );

    found.push(opened.bytes);
  }

  return found;
}
