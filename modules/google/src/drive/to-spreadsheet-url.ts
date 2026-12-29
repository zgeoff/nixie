import { SHEETS_ORIGIN } from '../constants.ts';

export function toSpreadsheetURL(googleID: string): string {
  return `${SHEETS_ORIGIN}/v4/spreadsheets/${encodeURIComponent(googleID)}`;
}
