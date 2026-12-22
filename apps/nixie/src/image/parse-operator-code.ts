import invariant from 'tiny-invariant';

// The code in the line that nixie enrol-code prints.
export function parseOperatorCode(printed: string): string {
  const code = /^enrolment code (?<code>\S+),/mu.exec(printed)?.groups?.['code'];

  invariant(code !== undefined, `nixie enrol-code printed no code: ${printed}`);

  return code;
}
