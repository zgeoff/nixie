// About 4 characters make a token: a budget needs a stable count more than an exact one.
export function countTokens(text: string): number {
  return Math.ceil(text.length / 4);
}
