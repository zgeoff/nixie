// Everyone whom Google emails about a change of an event: its guests and those that the change adds. A
// guest that it takes out hears of that too, and is among them already.
export function collectReached(guests: readonly string[], added: readonly string[]): string[] {
  return [...new Set([...guests, ...added])];
}
