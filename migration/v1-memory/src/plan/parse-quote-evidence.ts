// v1 stores a version's evidence as JSON { recordSequence, start, end }.
export interface QuoteEvidence {
  readonly recordSequence: number;
  readonly start: number;
  readonly end: number;
}

export function parseQuoteEvidence(column: string | null): QuoteEvidence | null {
  if (column === null) {
    return null;
  }

  const value: unknown = JSON.parse(column);

  if (
    typeof value !== 'object' ||
    value === null ||
    !('recordSequence' in value) ||
    !('start' in value) ||
    !('end' in value) ||
    typeof value.recordSequence !== 'number' ||
    typeof value.start !== 'number' ||
    typeof value.end !== 'number'
  ) {
    throw new Error(`v1 version evidence is not { recordSequence, start, end }: ${column}`);
  }

  return { recordSequence: value.recordSequence, start: value.start, end: value.end };
}
