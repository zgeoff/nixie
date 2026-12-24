// A limit as you write it: null for an empty field, wrong for text that is no limit.
export function parseMeterText(meter: 'turns' | 'dollars', text: string): number | 'wrong' | null {
  const trimmed = text.trim();

  if (trimmed === '') {
    return null;
  }

  const pattern = meter === 'turns' ? /^\d{1,9}$/u : /^\d{1,9}(?:\.\d+)?$/u;
  const value = Number(trimmed);

  return pattern.test(trimmed) && value > 0 ? value : 'wrong';
}
