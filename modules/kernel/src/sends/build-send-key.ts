// The key a provider sees, from the action's ID and the send's place among that action's sends, so
// an action approved again, such as after a restore, reaches the provider under the same key.
export function buildSendKey(actionID: string, place: number): string {
  return `${actionID}.${place}`;
}
