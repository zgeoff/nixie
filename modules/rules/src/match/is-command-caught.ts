// Whether any command in the text starts with the words given. An ask or a deny reads the text loosely,
// because a line that a strict read refuses must still meet the rule that stops it.
export function isCommandCaught(first: string, command: string): boolean {
  const wanted = first.normalize('NFC').split(' ');

  return command
    .normalize('NFC')
    .replaceAll(/\\\r?\n/gu, '')
    .split(/[;&|()`{}\n\r]+/u)
    .map((piece) => collectLooseWords(piece))
    .some((words) => wanted.every((word, index) => words[index] === word));
}

// The words without their quotes, their escapes or the settings before the command.
function collectLooseWords(piece: string): readonly string[] {
  const words = piece
    .replaceAll(/['"\\]/gu, '')
    .split(/\s+/u)
    .filter((word) => word !== '');

  const start = words.findIndex((word) => !/^[A-Za-z_]\w*\+?=/u.test(word));

  return start === -1 ? [] : words.slice(start);
}
