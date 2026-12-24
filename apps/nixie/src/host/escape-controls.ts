// The characters that move the cursor, colour or end a line, or turn the direction of the text after
// them, in a terminal. JSON leaves the ones from U+007F on as they are.
const CONTROLS = /[\p{Cc}\p{Bidi_Control}\u2028\u2029]/gu;

// Writes each control character as JSON escapes it, so text from outside can't steer the terminal it
// is printed on, and a line of JSON still reads back as the same value.
export function escapeControls(line: string): string {
  return line.replaceAll(
    CONTROLS,
    (control) => `\\u${control.codePointAt(0)?.toString(16).padStart(4, '0') ?? ''}`,
  );
}
