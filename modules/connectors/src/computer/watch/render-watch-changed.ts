import type { LogRecord } from '@heynixie/log/records';
import type { InboxRenderContext } from '@heynixie/tasks/inbox';
import { capitalizeFirst, renderSystemMessage } from '@heynixie/wire/text';
import { watchChangedCodec } from './watch-changed-codec';

export function renderWatchChanged(record: LogRecord, context: InboxRenderContext): string {
  const change = watchChangedCodec.decode(record.payload);
  const action = change.isWatched ? 'opened' : 'closed';

  return renderSystemMessage({
    type: 'computer',
    at: context.at,
    body: `[${change.shortID}] ${capitalizeFirst(context.ownerName)} ${action} the live view of your computer.`,
  });
}
