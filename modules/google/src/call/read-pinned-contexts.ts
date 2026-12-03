import type { ConnectorContext } from '@heynixie/connections/connector';
import type { GmailAccess } from '../gmail/types';

// The live connections a run may use for a tool: all of them with no pins, otherwise those the pins
// name. Each pin is read on its own, so no account outside the pins is opened.
export async function readPinnedContexts(
  access: Pick<GmailAccess, 'readLiveContexts'>,
  pinned: readonly string[] | undefined,
): Promise<readonly ConnectorContext[]> {
  if (pinned === undefined) {
    return access.readLiveContexts();
  }

  const found = await Promise.all(
    [...new Set(pinned)].map((connection) => access.readLiveContexts(connection)),
  );

  return found.flat();
}
