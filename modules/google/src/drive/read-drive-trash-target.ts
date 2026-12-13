import type { ConnectorContext } from '@heynixie/connections/connector';
import type { JSONObject } from '@heynixie/log/records';
import type { PrepareRefusal } from '@heynixie/tools/definition';
import { z } from 'zod';
import { buildFailureRefusal } from '../call/build-failure-refusal';
import { buildGoogleFailure } from '../call/build-google-failure';
import { callGoogle } from '../call/call-google';
import { forgottenOutcome } from '../call/forgotten-outcome';
import { parseItemID } from '../gmail/parse-item-id';
import { readCallContext } from '../gmail/read-call-context';
import type { GoogleDeps } from '../types';
import { checkMyDriveFolder } from './check-my-drive-folder';

// Drive omits some fields for files on shared drives. Never infer privacy or ownership from
// a missing field.
const metadataSchema = z.object({
  id: z.string(),
  name: z.string().min(1),
  mimeType: z.string().min(1),
  version: z.string().regex(/^\d+$/u),
  trashed: z.boolean(),
  ownedByMe: z.boolean(),
  shared: z.boolean(),
  capabilities: z.object({ canTrash: z.boolean() }),
  parents: z.tuple([z.string().min(1)]),
  spaces: z.tuple([z.literal('drive')]),
  driveId: z.never().optional(),
});

interface TrashTarget {
  readonly status: 'ready';
  readonly context: ConnectorContext;
  readonly path: string;
  readonly card: {
    readonly file: string;
    readonly account: string;
    readonly folder: string;
    readonly name: string;
    readonly version: string;
    readonly type: string;
  };
}

export async function readDriveTrashTarget(
  deps: GoogleDeps,
  input: JSONObject,
  preparedFolder?: string,
): Promise<TrashTarget | PrepareRefusal> {
  const file = input['file'];
  const item = typeof file === 'string' ? parseItemID(file) : null;

  if (
    typeof file !== 'string' ||
    item === null ||
    item.connection !== input['connection'] ||
    item.id === '.' ||
    item.id === '..'
  ) {
    return { status: 'error', message: 'BAD_ITEM_ID: use the file ID from drive.search' };
  }

  const context = await readCallContext(deps.access, input);

  if (context === null) {
    return forgottenOutcome;
  }

  // At execution check the recorded folder first, so the last read before the move is
  // always the file itself. The card comparison also checks the file still has this parent.
  if (preparedFolder !== undefined) {
    const refusal = await checkMyDriveFolder(deps.hosts, context, preparedFolder);

    if (refusal !== null) {
      return refusal;
    }
  }

  const path = `/drive/v3/files/${encodeURIComponent(item.id)}`;

  const reply = await callGoogle(deps.hosts, context, {
    path,
    query: {
      fields:
        'id,name,mimeType,version,parents,spaces,driveId,ownedByMe,shared,trashed,capabilities(canTrash)',
    },
  });

  if (reply.kind === 'error') {
    return buildFailureRefusal(buildGoogleFailure(reply));
  }

  const parsed = metadataSchema.safeParse(reply.body);

  if (!parsed.success || parsed.data.id !== item.id) {
    return {
      status: 'error',
      message: 'Drive did not confirm a file in My Drive with all required details.',
    };
  }

  const current = parsed.data;

  if (
    current.mimeType === 'application/vnd.google-apps.folder' ||
    current.shared ||
    !current.ownedByMe ||
    current.trashed ||
    !current.capabilities.canTrash
  ) {
    return {
      status: 'error',
      message:
        'You can only trash a private file in My Drive that the connected account owns and can move to trash.',
    };
  }

  const [folder] = current.parents;

  if (preparedFolder === undefined) {
    const refusal = await checkMyDriveFolder(deps.hosts, context, folder);

    if (refusal !== null) {
      return refusal;
    }
  }

  return {
    status: 'ready',
    context,
    path,
    card: {
      file,
      folder,
      account: context.account,
      name: current.name,
      version: current.version,
      type: current.mimeType,
    },
  };
}
