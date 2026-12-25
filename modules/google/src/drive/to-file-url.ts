import { FILES_URL } from './constants.ts';

export function toFileURL(googleID: string, base = FILES_URL): string {
  return `${base}/${encodeURIComponent(googleID)}`;
}
