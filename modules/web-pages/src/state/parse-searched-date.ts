import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { WEB_KINDS } from '../constants.ts';

const searchedClear = z.object({ date: z.iso.date() });

export function parseSearchedDate(clear: unknown): string {
  return parseStored(WEB_KINDS.searched, searchedClear, clear).date;
}
