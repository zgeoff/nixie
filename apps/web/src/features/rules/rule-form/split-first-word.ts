export interface SplitLine {
  readonly first: string;

  // what follows the first word, or empty when nothing does
  readonly rest: string;
}

export function splitFirstWord(line: string): SplitLine {
  const groups = /^(?<first>\S*)\s*(?<rest>.*)$/u.exec(line.trim())?.groups;

  return { first: groups?.['first'] ?? '', rest: groups?.['rest'] ?? '' };
}
