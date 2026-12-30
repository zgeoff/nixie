export function parseToolNames(text: string): string[] {
  return [...new Set(text.split(/[\s,]+/u).filter((name) => name !== ''))];
}
