const MAX_LINE = 80;

// The first line of a message, short enough to name a thread or a check by.
export function pickFirstLine(text: string): string {
  const [line = ''] = text.trim().split('\n');

  return [...line].slice(0, MAX_LINE).join('');
}
