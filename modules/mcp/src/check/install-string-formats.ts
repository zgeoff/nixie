import { format } from '@cfworker/json-schema';
import { isDateTime } from './is-date-time.ts';
import { isTime } from './is-time.ts';

// An MCP server writes a time's offset as +0000 as often as +00:00; cfworker accepts only the
// second, and its one shared table serves every schema. With no prototype, a format named like
// hasOwnProperty finds no inherited method to run.
export function installStringFormats(): void {
  Object.setPrototypeOf(format, null);
  Object.assign(format, { time: isTime, 'date-time': isDateTime, byte: isByte });
}

const bytePattern = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/mu;

function isByte(text: string): boolean {
  return bytePattern.test(text);
}
