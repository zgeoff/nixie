// The UTF-8 bytes of a text read as latin1, the text every scrub matches against.
export function toLatin1(text: string): string {
  return Buffer.from(text, 'utf8').toString('latin1');
}
