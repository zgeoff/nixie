import type { LogRecord } from '@heynixie/log/records';
import type { InboxRenderContext } from '@heynixie/tasks/inbox';
import { toolChangedCodec } from '@heynixie/tasks/inbox';
import { renderSystemMessage } from '@heynixie/wire/text';

// What a task reads at its next step when a server changed a tool its tool list holds, or dropped
// it.
export function renderToolChangeNote(record: LogRecord, context: InboxRenderContext): string {
  const note = toolChangedCodec.decode(record.payload);

  const body =
    note.toHash === null
      ? `${note.tool} is gone: its server no longer lists it.`
      : `${note.tool} changed on its server (${shortHash(note.fromHash)} to ${shortHash(note.toHash)}). ` +
        'The tool list holds the new form.';

  return renderSystemMessage(
    { type: 'mcp', at: context.at, body: `[#${record.sequence}] ${body}` },
    context.mint(),
  );
}

const shownHashLength = 12;

function shortHash(hash: string | null): string {
  return hash === null ? 'none' : hash.replace(/^sha256:/u, '').slice(0, shownHashLength);
}
