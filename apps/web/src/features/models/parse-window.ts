// The window that the user typed: null for the whole one, or undefined for one that nixie can't take.
export function parseWindow(text: string, most: number): number | null | undefined {
  if (text.trim() === '') {
    return null;
  }

  const tokens = Number(text);

  return Number.isInteger(tokens) && tokens > 0 && tokens <= most ? tokens : undefined;
}
