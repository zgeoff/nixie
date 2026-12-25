const MAX_CHARACTERS = 100;

// The model's answer as the line to show, or null for one that is no short phrase on one line.
export function pickLine(answer: string): string | null {
  const line = answer.trim();

  const isPhrase =
    line !== '' && line.length <= MAX_CHARACTERS && !/[\r\n\p{Zl}\p{Zp}]/u.test(line);

  return isPhrase ? line : null;
}
