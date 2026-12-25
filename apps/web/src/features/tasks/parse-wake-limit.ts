const MAX_TIMES = 1000;

// How many times in a row, as you write it, or null for text that nixie would refuse.
export function parseWakeLimit(text: string): number | null {
  const trimmed = text.trim();
  const times = Number(trimmed);

  return /^\d{1,4}$/u.test(trimmed) && times >= 1 && times <= MAX_TIMES ? times : null;
}
