// What signing out does to the messages that nixie may not have.
export function describeLostMessages(count: number): string {
  return count === 1
    ? 'One message might not have reached Nixie. Signing out deletes the copy on this device.'
    : `${String(count)} messages might not have reached Nixie. Signing out deletes the copies on this device.`;
}
