const MAX_TOKEN_LENGTH = 200;

export function isPossibleToken(token: string): boolean {
  return token.trim() !== '' && token.length <= MAX_TOKEN_LENGTH;
}
