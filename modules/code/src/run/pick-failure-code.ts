// Neither pattern fits a sentence, a path or a line of output, so no text of an error comes through.
const FIXED_CODE = /^[A-Z][\dA-Z_]{0,39}$/u;
const CLASS_NAME = /^[A-Za-z][\dA-Za-z]{0,39}$/u;

// What a log may say of an error whose message can quote anything: the first code in the error or its
// causes, or the error's class name.
export function pickFailureCode(error: unknown): string {
  if (!(error instanceof Error)) {
    return 'UNKNOWN';
  }

  const seen = new Set<unknown>();

  for (let held: unknown = error; held instanceof Error && !seen.has(held); held = held.cause) {
    seen.add(held);

    const code = 'code' in held ? held.code : undefined;

    if (typeof code === 'string' && FIXED_CODE.test(code)) {
      return code;
    }
  }

  return CLASS_NAME.test(error.name) ? error.name : 'Error';
}
