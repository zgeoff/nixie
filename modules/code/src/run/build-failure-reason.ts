const REASON_CHARACTERS = 500;
const CUT = '[cut]';

// Why the run broke, for the operator's log, without what the error quotes of the held texts: the
// program and what it printed.
export function buildFailureReason(error: unknown, held: readonly string[]): string {
  const whole = error instanceof Error ? error.message : String(error);
  const reason = whole.slice(0, REASON_CHARACTERS);
  const cuts = [...collectPieces(reason, held), ...collectShortLines(reason, held)];

  return Array.from({ length: reason.length }, (_, at) => {
    const isCut = cuts.some((cut) => at >= cut.from && at < cut.to);
    const isCutBefore = cuts.some((cut) => at - 1 >= cut.from && at - 1 < cut.to);

    if (isCut) {
      return isCutBefore ? '' : CUT;
    }

    return reason.charAt(at);
  }).join('');
}

interface Span {
  readonly from: number;
  readonly to: number;
}

// The shortest piece of a longer line that counts as a quote of it.
const PIECE_CHARACTERS = 12;

function collectPieces(reason: string, held: readonly string[]): Span[] {
  return Array.from({ length: Math.max(reason.length - PIECE_CHARACTERS + 1, 0) }, (_, from) => ({
    from,
    to: from + PIECE_CHARACTERS,
  })).filter((span) => {
    const piece = reason.slice(span.from, span.to);

    return held.some((text) => text.includes(piece));
  });
}

// A line this short, such as a brace, says nothing of the run, and would cut words of the reason.
const SHORTEST_LINE_CHARACTERS = 4;

function collectShortLines(reason: string, held: readonly string[]): Span[] {
  const lines = new Set(held.flatMap((text) => text.split('\n')).map((line) => line.trim()));

  return [...lines]
    .filter((line) => line.length >= SHORTEST_LINE_CHARACTERS && line.length < PIECE_CHARACTERS)
    .flatMap((line) =>
      Array.from({ length: reason.length }, (_, from) => ({ from, to: from + line.length })).filter(
        (span) => reason.startsWith(line, span.from),
      ),
    );
}
