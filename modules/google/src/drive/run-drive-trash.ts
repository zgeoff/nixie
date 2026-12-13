import type { ProviderResponse } from '@heynixie/connections/connector';
import type { JSONObject } from '@heynixie/log/records';
import { z } from 'zod';
import { callGoogle } from '../call/call-google';
import { pickGoogleErrorResponse } from '../call/pick-google-error-response';
import { buildItemID } from '../gmail/build-item-id';
import type { GoogleDeps } from '../types';
import { isSameTrashFile } from './is-same-trash-file';
import { readDriveCard } from './read-drive-card';
import { readDriveTrashTarget } from './read-drive-trash-target';

const trashedSchema = z.object({ id: z.string(), trashed: z.literal(true) });

export async function runDriveTrash(
  deps: GoogleDeps,
  input: JSONObject,
  sequence: number | null,
): Promise<ProviderResponse> {
  const expected = sequence === null ? null : await readDriveCard(deps.log, sequence);
  const folder = expected?.['folder'];

  if (expected === null || folder === undefined) {
    return { kind: 'refused', reason: 'The original Drive file details are no longer available.' };
  }

  // No write has started, so a lost response to any metadata read is safe to retry.
  const target = await readDriveTrashTarget(deps, input, folder).catch(() => null);

  if (target === null) {
    return { kind: 'refused_retryable', reason: 'Drive did not answer the file check.' };
  }

  if (target.status === 'error') {
    const failure = target.failure;

    if (failure?.code === 'rate_limited' || failure?.code === 'failed') {
      return {
        kind: 'refused_retryable',
        reason: target.message,
        ...(failure.retryAfterMs === undefined ? {} : { retryAfterMs: failure.retryAfterMs }),
      };
    }

    return { kind: 'refused', reason: target.message };
  }

  if (!isSameTrashFile(expected, target.card)) {
    return {
      kind: 'refused',
      reason: 'FILE_CHANGED: check the current file before asking to trash it again.',
    };
  }

  // Drive has no version condition on this update. A change after the last read can still race it.
  const reply = await callGoogle(deps.hosts, target.context, {
    path: target.path,
    method: 'PATCH',
    query: { fields: 'id,trashed' },
    json: { trashed: true },
  });

  if (reply.kind === 'error') {
    return pickGoogleErrorResponse(reply);
  }

  const updated = trashedSchema.safeParse(reply.body);

  if (
    !updated.success ||
    buildItemID(target.context.connection, updated.data.id) !== target.card.file
  ) {
    return { kind: 'ambiguous', reason: 'Drive did not confirm the move to trash.' };
  }

  return { kind: 'success', result: { file: target.card.file, trashed: true } };
}
