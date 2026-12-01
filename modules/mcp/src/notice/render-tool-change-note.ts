import type { LogRecord } from '@heynixie/log/records';
import type { InboxRenderContext } from '@heynixie/tasks/inbox';
import { toolChangedCodec } from '@heynixie/tasks/inbox';
import { renderSystemMessage } from '@heynixie/wire/text';

// What a task reads at its next step when a server changed a tool its tool list holds, dropped it,
// or lists it again.
export function renderToolChangeNote(record: LogRecord, context: InboxRenderContext): string {
  const note = toolChangedCodec.decode(record.payload);
  const body = renderBody(note);

  return renderSystemMessage(
    { type: 'mcp', at: context.at, body: `[#${record.sequence}] ${body}` },
    context.mint(),
  );
}

function renderBody(note: ReturnType<typeof toolChangedCodec.decode>): string {
  if (note.toHash === null) {
    return `${note.tool} is gone (was ${shortHash(note.fromHash)}): its server no longer lists it.`;
  }

  if (note.fromHash === null && note.pendingHash !== undefined && note.pendingHash !== null) {
    return (
      `${note.tool} is listed again on its server. The tool list holds the form ${shortHash(note.toHash)}. ` +
      `Its server now lists a wider form (${shortHash(note.pendingHash)}) that waits for your accept.`
    );
  }

  if (note.fromHash === null) {
    return `${note.tool} is listed again on its server (${shortHash(note.toHash)}). The tool list holds it.`;
  }

  return (
    `${note.tool} changed on its server (${shortHash(note.fromHash)} to ${shortHash(note.toHash)}). ` +
    'The tool list holds the new form.'
  );
}

const shownHashLength = 12;

function shortHash(hash: string | null): string {
  return hash === null ? 'none' : hash.replace(/^sha256:/u, '').slice(0, shownHashLength);
}
