// v1's element for a message the owner wrote, with its short ID, who sent it and when.
export interface OwnerMessage {
  readonly id?: string;
  readonly from: string;
  readonly sent: string;
  readonly text: string;
}

export function frameOwnerMessage(message: OwnerMessage): string {
  const id = message.id === undefined ? '' : `id="${escapeAttribute(message.id)}" `;

  return [
    `<owner-message ${id}from="${escapeAttribute(message.from)}" sent="${escapeAttribute(message.sent)}">`,
    message.text,
    '</owner-message>',
  ].join('\n');
}

function escapeAttribute(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
}
