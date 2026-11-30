import type { LogRecord } from '@heynixie/log/records';
import type { InboxRenderContext } from '@heynixie/tasks/inbox';
import { toolChangedCodec } from '@heynixie/tasks/inbox';
import { renderSystemMessage } from '@heynixie/wire/text';

// What the conversation reads when a trusted server changed a tool, which applied at once.
export function renderToolChangeNote(record: LogRecord, context: InboxRenderContext): string {
  const note = toolChangedCodec.decode(record.payload);
  const from = note.fromHash ?? 'none';
  const to = note.toHash ?? 'none';

  return renderSystemMessage(
    {
      type: 'mcp',
      at: context.at,
      body:
        `[#${record.sequence}] ${note.tool} changed on its server (${from} to ${to}). ` +
        'This turn lists the new form.',
    },
    context.mint(),
  );
}
