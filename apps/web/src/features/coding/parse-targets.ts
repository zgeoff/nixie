// The machines you typed, with commas or line breaks between them, each one once.
export function parseTargets(text: string): string[] {
  const names = text
    .split(/[,\n]/u)
    .map((name) => name.trim())
    .filter((name) => name !== '');

  return [...new Set(names)];
}
