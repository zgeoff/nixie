export class InvisibleCharacterError extends Error {
  override readonly name = 'InvisibleCharacterError';

  readonly code = 'INVISIBLE_CHARACTER';

  constructor(field: string, character: string, position: number) {
    super(
      `refused: ${field} holds the invisible character ${character} at position ${String(position)}. Write it again without that character`,
    );
  }
}
