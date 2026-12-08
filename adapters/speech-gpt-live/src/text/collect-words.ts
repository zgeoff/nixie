import { numberWords } from './number-words';

export interface Word {
  readonly endChar: number;

  // lower case, with a number word as its digits, so spoken and sent words compare
  readonly normal: string;
}

// The words of a text, in order, each with where it ends in the text.
export function collectWords(text: string): Word[] {
  return [...text.matchAll(/[\p{L}\p{N}'’]+/gu)].map((found) => {
    const lower = found[0].toLowerCase().replaceAll('’', "'");

    return { endChar: found.index + found[0].length, normal: numberWords[lower] ?? lower };
  });
}
