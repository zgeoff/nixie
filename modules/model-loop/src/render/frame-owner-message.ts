// v1's element for a message the owner wrote, with its short ID, who sent it, when, and from which
// device.
export interface OwnerMessage {
  readonly id?: string;
  readonly from: string;
  readonly sent: string;

  // the device it came from, left out when that has no name
  readonly session?: string;
  readonly text: string;
}

export function frameOwnerMessage(message: OwnerMessage): string {
  const id = message.id === undefined ? '' : `id="${escapeAttribute(message.id)}" `;

  const session =
    message.session === undefined ? '' : ` session="${escapeAttribute(message.session)}"`;

  return [
    `<owner-message ${id}from="${escapeAttribute(message.from)}" sent="${escapeAttribute(message.sent)}"${session}>`,
    message.text,
    '</owner-message>',
  ].join('\n');
}

function escapeAttribute(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
}
