export interface OperatorCode {
  readonly code: string;
  readonly expiresAtMs: number;
}

// The line that nixie enrol-code prints for a code.
export function formatOperatorCode(issued: OperatorCode): string {
  return `enrolment code ${issued.code}, works once until ${new Date(issued.expiresAtMs).toISOString()}`;
}
