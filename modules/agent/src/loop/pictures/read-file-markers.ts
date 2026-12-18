import type { ThreadFiles } from '@heynixie/files';
import { renderFileMarkers } from '../../pictures/render-file-markers.ts';
import type { ThreadMessage } from '../../types.ts';
import { toBlockID } from '../render/to-block-id.ts';
import { readFileInfos } from './read-file-infos.ts';

// A marker for each file a message brought, as a transcript that opens again shows it.
export async function readFileMarkers(
  files: ThreadFiles | undefined,
  threadID: string,
  message: ThreadMessage,
): Promise<readonly string[]> {
  const found = await readFileInfos(files, threadID, message.files);

  return renderFileMarkers(found, toBlockID(message.messageID));
}
