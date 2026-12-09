// What the vault says of a locked password, whose length it can't read until a tap opens it
export function buildLockedGuardNote(minChars: number): string {
  return (
    `it is locked, so nixie can't read its length; nixie can't redact a password shorter than ` +
    `${minChars} characters`
  );
}
