// What signing out does to the messages that nixie may not have.
export function describeLostMessages(count: number): string {
  return count === 1
    ? 'nixie may not have 1 message you wrote. Signing out removes it from this browser.'
    : `nixie may not have ${String(count)} messages you wrote. Signing out removes them from this browser.`;
}
