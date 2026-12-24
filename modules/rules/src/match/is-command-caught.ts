// Whether a text holds the words given in a row, in any of its commands. An ask or a deny reads the text
// loosely, because a line that a strict read refuses must still meet the rule that stops it. So it
// also catches the words after another command, such as sudo.
export function isCommandCaught(first: string, command: string): boolean {
  const wanted = first.normalize('NFC').split(' ');

  return (
    command
      .normalize('NFC')
      .replaceAll(/\\\r?\n/gu, '')

      // In 2>&1, &>out and >|out, the & or the | belongs to the redirect and ends no command.
      .replaceAll(/&?(?<arrows>[<>]+)[&|]?/gu, '$<arrows>')
      .split(/[;&|()`{}\n\r]+/u)
      .flatMap((piece) => [
        collectLooseWords(piece.replaceAll(/[<>]+/gu, ' ')),
        collectLooseWords(piece.replaceAll(/\d*[<>]+\s*[^\s<>]*/gu, ' ')),
      ])
      .some((words) =>
        words.some((_word, start) => wanted.every((word, index) => words[start + index] === word)),
      )
  );
}

// The words without their quotes and escapes.
function collectLooseWords(piece: string): readonly string[] {
  return piece
    .replaceAll(/['"\\]/gu, '')
    .split(/\s+/u)
    .filter((word) => word !== '');
}
