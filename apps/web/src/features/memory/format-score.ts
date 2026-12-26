// How well a memory matched by words. One that no search by words brought has no score. A common word
// scores near zero, such as 1.1e-6, so a score below 0.01 keeps its digits.
export function formatScore(score: number | null): string {
  if (score === null) {
    return '–';
  }

  return Math.abs(score) >= 0.01 || score === 0 ? score.toFixed(2) : score.toExponential(1);
}
