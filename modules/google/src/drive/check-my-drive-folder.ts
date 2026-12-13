import type { ConnectorContext } from '@heynixie/connections/connector';
import type { PrepareRefusal } from '@heynixie/tools/definition';
import { z } from 'zod';
import { buildFailureRefusal } from '../call/build-failure-refusal';
import { buildGoogleFailure } from '../call/build-google-failure';
import { callGoogle } from '../call/call-google';
import type { GoogleHosts } from '../types';

const rootSchema = z.object({ id: z.string().min(1) });

const folderSchema = rootSchema.extend({
  parents: z.tuple([z.string().min(1)]),
  mimeType: z.literal('application/vnd.google-apps.folder'),
  driveId: z.never().optional(),
  trashed: z.literal(false),
});

const outside = {
  status: 'error',
  message: 'Drive did not confirm that the file is in My Drive.',
} as const;

// The drive space includes files outside My Drive. Only a chain of folders back to this
// account's root establishes that the file is inside it.
export async function checkMyDriveFolder(
  hosts: GoogleHosts,
  context: ConnectorContext,
  folder: string,
): Promise<PrepareRefusal | null> {
  const root = await callGoogle(hosts, context, {
    path: '/drive/v3/files/root',
    query: { fields: 'id' },
  });

  if (root.kind === 'error') {
    return buildFailureRefusal(buildGoogleFailure(root));
  }

  const parsed = rootSchema.safeParse(root.body);

  if (!parsed.success) {
    return outside;
  }

  const seen = new Set<string>();

  let current = folder;

  while (current !== parsed.data.id) {
    if (seen.has(current) || current === '.' || current === '..') {
      return outside;
    }

    seen.add(current);

    const reply = await callGoogle(hosts, context, {
      path: `/drive/v3/files/${encodeURIComponent(current)}`,
      query: { fields: 'id,parents,mimeType,driveId,trashed' },
    });

    if (reply.kind === 'error') {
      return buildFailureRefusal(buildGoogleFailure(reply));
    }

    const parent = folderSchema.safeParse(reply.body);

    if (!parent.success || parent.data.id !== current) {
      return outside;
    }

    current = parent.data.parents[0];
  }

  return null;
}
