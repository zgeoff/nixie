import type { JsonValue } from '@heynixie/kernel';

export function toArgumentText(value: JsonValue): string {
  return typeof value === 'string' ? value : JSON.stringify(value);
}
