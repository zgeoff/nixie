import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';

const viewClear = z.object({
  kind: z.enum(['page', 'screen']),
  guest: z.string(),
  tab: z.string().nullable(),
  page: z.int().nullable(),

  // the files with its words and its picture
  text: z.string().nullable(),
  picture: z.string().nullable(),
});

const openedClear = z.object({ action: z.string(), isNewDisk: z.boolean() });
const takenClear = z.object({ connection: z.string(), thread: z.string().nullable() });

// how: who or what ended it. lastTab: the newest tab that the user left open.
const handedClear = z.object({
  how: z.enum(['handed-back', 'taken-back', 'closed', 'idle', 'lost']),
  lastTab: z.string().nullable(),
});

const askedClear = z.object({ thread: z.string(), lapsesAtMs: z.int() });

// What each of the computer's events keeps in the clear.
export const parseClear = {
  viewed: (clear: unknown) => parseStored('computer.viewed', viewClear, clear),
  opened: (clear: unknown) => parseStored('computer.opened', openedClear, clear),
  takenOver: (clear: unknown) => parseStored('computer.taken-over', takenClear, clear),
  handedBack: (clear: unknown) => parseStored('computer.handed-back', handedClear, clear),
  asked: (clear: unknown) => parseStored('computer.asked', askedClear, clear),
};
