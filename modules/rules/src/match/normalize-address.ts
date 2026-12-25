// An address in the one form that rules compare, so a rule and an action that write one person in two
// ways meet: trimmed, in lower case and in composed letters. A pattern takes the same form.
export function normalizeAddress(address: string): string {
  return address.trim().normalize('NFC').toLowerCase().normalize('NFC');
}
