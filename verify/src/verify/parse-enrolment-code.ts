// The host command prints one line, which holds the code and then the time it lapses.
export function parseEnrolmentCode(printed: string): string | null {
  return /^enrolment code (?<code>[^\s,]+),/mu.exec(printed)?.groups?.['code'] ?? null;
}
