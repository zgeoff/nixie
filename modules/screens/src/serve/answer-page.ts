import type { FrameAnswer } from '@heynixie/http-surface';
import { readInstanceInputs } from '../state/read-instance-inputs.ts';
import { readScreenRow } from '../state/read-screen-row.ts';
import { readShownScreen } from '../state/read-shown-screen.ts';
import type { ShownScreen } from '../state/read-shown-screen.ts';
import { parseFramePath } from './parse-frame-path.ts';
import { readFileAnswer } from './read-file-answer.ts';
import { readFrameFile } from './read-frame-file.ts';
import type { ServeParts, Ticket } from './types.ts';

// Answers one file of what a ticket opens. The request brings no session, so each one asks whether the
// browser that got the ticket is still open and still shows the thing.
export async function answerPage(
  parts: ServeParts,
  address: string,
  origin: string,
): Promise<FrameAnswer | null> {
  const asked = parseFramePath(address);
  const ticket = asked === null ? null : parts.tickets.find(asked.ticket);

  if (asked === null || ticket === null) {
    return null;
  }

  const isAllowed = await probeTicket(parts, ticket);

  if (!isAllowed) {
    return null;
  }

  const target = ticket.target;

  if (target.kind === 'picture') {
    return asked.path === null ? readFileAnswer(parts, target.fileID) : null;
  }

  return asked.path === null
    ? null
    : readFrameFile(
        parts,
        {
          widgetID: target.widgetID,
          revision: target.revision,
          readInputs: () => readInstanceInputs(parts.read, target.instanceID),
        },
        asked.path,
        origin,
      );
}

function probeTicket(parts: ServeParts, ticket: Ticket): Promise<boolean> {
  return parts.read(async (tx) => {
    const isOpen = await parts.screens.options.isSessionOpen(tx.wired, ticket.sessionID);
    const row = await readScreenRow(tx, { screenID: ticket.screenID });

    if (!isOpen || row === null) {
      return false;
    }

    const shown = await readShownScreen(tx, row, tx.nowMs);

    return isTargetShown(shown, ticket.target);
  });
}

function isTargetShown(shown: ShownScreen, target: Ticket['target']): boolean {
  if (target.kind === 'picture') {
    return [shown.show?.shownID, shown.idle?.shownID].includes(target.shownID);
  }

  return (shown.layout?.regions ?? []).some(
    (region) =>
      region.page?.shownID === target.shownID &&
      region.page.instance.instanceID === target.instanceID &&
      region.page.instance.revision === target.revision,
  );
}
