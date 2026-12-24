import { TEXT_LIMIT_CHARACTERS } from '../constants.ts';

// The sentence of an operation's description that stands beside its function in the list: the first. A
// very long one is cut, because a connected server may write any length. Each control character counts
// as a space, because the quotes around a server's words would make it six characters.
export function pickGuidance(description: string): string {
  const flat = description.replaceAll(/[\s\p{Cc}]+/gu, ' ').trim();
  const sentence = /^.*?[.!?](?= |$)/u.exec(flat)?.[0] ?? flat;

  return sentence.length > TEXT_LIMIT_CHARACTERS
    ? `${sentence.slice(0, TEXT_LIMIT_CHARACTERS)}…`
    : sentence;
}
