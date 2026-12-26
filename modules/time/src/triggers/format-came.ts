// A time that came, as a model reads it: a time is text by then.
export interface ShownCame {
  readonly dueAtMs: number | string;
  readonly isLate: boolean;
  readonly missed: number | string;
}

export function formatCame(shown: ShownCame): string {
  const due = String(shown.dueAtMs);
  const missed = Number(shown.missed);
  const came = shown.isLate ? `This was due at ${due}, and it came late.` : `It is ${due}.`;

  if (missed === 0) {
    return came;
  }

  return missed === 1
    ? `${came} 1 earlier time was missed.`
    : `${came} ${String(missed)} earlier times were missed.`;
}
