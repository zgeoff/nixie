// One word of a command that a person pastes into a shell, quoted only when it has to be.
export function formatShellWord(word: string): string {
  return /^[\w@%+=:,./-]+$/u.test(word) ? word : `'${word.replaceAll("'", String.raw`'\''`)}'`;
}
