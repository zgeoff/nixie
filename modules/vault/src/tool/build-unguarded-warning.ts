// What the vault says of a password that nixie can't redact
export function buildUnguardedWarning(minChars: number): string {
  return `its password is shorter than ${minChars} characters, so nixie can't redact it`;
}
