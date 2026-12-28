import type { Ticket } from './types.ts';

export interface Tickets {
  // The same ticket for the same thing, so a page that is sent again isn't loaded again.
  readonly issue: (ticket: Ticket) => string;
  readonly removeFile: (fileID: string) => boolean;
  readonly find: (value: string) => Ticket | null;
}

const MAX_TICKETS = 1000;

// The tickets of the frames and pictures on the open screens, in memory. A ticket is the only
// permission of a request that brings no session, so each is random.
export function createTickets(): Tickets {
  const held = new Map<string, Ticket>();
  const values = new Map<string, string>();

  return {
    issue: (ticket) => {
      const key = buildKey(ticket);
      const value = values.get(key) ?? createValue();

      held.delete(value);
      held.set(value, ticket);
      values.set(key, value);

      const [oldest] = held;

      if (held.size > MAX_TICKETS && oldest !== undefined) {
        held.delete(oldest[0]);
        values.delete(buildKey(oldest[1]));
      }

      return value;
    },
    removeFile: (fileID) => {
      let removed = false;

      for (const [value, ticket] of held) {
        const target = ticket.target;

        if (target.kind === 'page' ? target.fileIDs.includes(fileID) : target.fileID === fileID) {
          held.delete(value);
          values.delete(buildKey(ticket));

          removed = true;
        }
      }

      return removed;
    },
    find: (value) => held.get(value) ?? null,
  };
}

function buildKey(ticket: Ticket): string {
  const target = ticket.target;

  const parts =
    target.kind === 'page'
      ? [target.shownID, target.instanceID, target.widgetID, String(target.revision)]
      : [target.shownID, target.fileID];

  return JSON.stringify([ticket.sessionID, ticket.screenID, target.kind, ...parts]);
}

function createValue(): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
}
