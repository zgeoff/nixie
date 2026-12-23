import { formatTurnGaps } from './format-turn-gaps.ts';
import type { TurnGaps } from './format-turn-gaps.ts';

// v1's element for a message the owner wrote, with its short ID, who sent it and when, the device it
// came from, and the gaps before the turn it starts.
export interface OwnerMessage {
  readonly id?: string;
  readonly from: string;
  readonly sent: string;
  readonly session?: string;

  // The owner said it aloud, such as on a call.
  readonly isSpoken?: boolean;
  readonly gaps?: TurnGaps;
  readonly text: string;
}

export function frameOwnerMessage(message: OwnerMessage): string {
  const id = message.id === undefined ? '' : `id="${escapeAttribute(message.id)}" `;
  const device = message.session?.replaceAll(/\s+/gu, ' ').trim() ?? '';
  const session = device === '' ? '' : ` session="${escapeAttribute(device)}"`;
  const spoken = message.isSpoken === true ? ' spoken="true"' : '';
  const gaps = formatTurnGaps(message.gaps ?? {});

  return [
    `<owner-message ${id}from="${escapeAttribute(message.from)}" sent="${escapeAttribute(message.sent)}"${session}${spoken}${gaps}>`,
    message.text,
    '</owner-message>',
  ].join('\n');
}

function escapeAttribute(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
}
