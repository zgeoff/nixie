// Why the run broke, for the operator's log, without what the error quotes of the held texts: the
// program and what it printed. Secrets go first, and from the held texts too, because a cut that
// takes part of a secret would leave the rest where no scrub knows it.
export function buildFailureReason(
  error: unknown,
  held: readonly string[],
  scrubText: (text: string) => string,
): string {
  const message = error instanceof Error ? error.message : String(error);
  const reason = scrubText(message);
  const texts = held.map((text) => scrubText(text));
  const cuts = [...collectPieces(reason, texts), ...collectShortLines(reason, texts)];

  return formatWithoutCuts(reason, cuts);
}

interface Span {
  readonly from: number;
  readonly to: number;
}

// The shortest piece of a longer line that counts as a quote of it.
const PIECE_CHARACTERS = 12;

// Reads the reason and each held text once, because both can hold a megabyte and nixie does nothing
// else meanwhile.
function collectPieces(reason: string, held: readonly string[]): Span[] {
  const pieces = new Set<string>();

  for (let from = 0; from + PIECE_CHARACTERS <= reason.length; from += 1) {
    pieces.add(reason.slice(from, from + PIECE_CHARACTERS));
  }

  const quoted = new Set<string>();

  for (const text of held) {
    for (let from = 0; from + PIECE_CHARACTERS <= text.length; from += 1) {
      const piece = text.slice(from, from + PIECE_CHARACTERS);

      if (pieces.has(piece)) {
        quoted.add(piece);
      }
    }
  }

  const spans: Span[] = [];

  for (let from = 0; from + PIECE_CHARACTERS <= reason.length; from += 1) {
    if (quoted.has(reason.slice(from, from + PIECE_CHARACTERS))) {
      spans.push({ from, to: from + PIECE_CHARACTERS });
    }
  }

  return spans;
}

// A line shorter than this, such as a brace or a digit, is cut only where it stands alone, because it
// is also part of many words of the reason.
const SHORTEST_LINE_CHARACTERS = 4;

// Looks up each short piece of the reason, because a program can print far more lines than that.
function collectShortLines(reason: string, held: readonly string[]): Span[] {
  const lines = new Set(held.flatMap((text) => text.split('\n')).map((line) => line.trim()));

  const spans: Span[] = [];

  for (let from = 0; from < reason.length; from += 1) {
    const longest = Math.min(PIECE_CHARACTERS - 1, reason.length - from);

    for (let length = 1; length <= longest; length += 1) {
      const span = { from, to: from + length };

      if (
        lines.has(reason.slice(span.from, span.to)) &&
        (length >= SHORTEST_LINE_CHARACTERS || isAlone(reason, span))
      ) {
        spans.push(span);
      }
    }
  }

  return spans;
}

const WORD_CHARACTER = /[\p{L}\p{N}_]/u;

function isAlone(reason: string, span: Span): boolean {
  return (
    !WORD_CHARACTER.test(reason.charAt(span.from - 1)) &&
    !WORD_CHARACTER.test(reason.charAt(span.to))
  );
}

const CUT = '[cut]';

function formatWithoutCuts(reason: string, cuts: readonly Span[]): string {
  const kept: string[] = [];
  let end = 0;

  for (const cut of cuts.toSorted((one, other) => one.from - other.from)) {
    if (cut.from > end || kept.length === 0) {
      kept.push(reason.slice(end, cut.from), CUT);
    }

    end = Math.max(end, cut.to);
  }

  return [...kept, reason.slice(end)].join('');
}
