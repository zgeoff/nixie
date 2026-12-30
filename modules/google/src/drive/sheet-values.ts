import { field } from '@heynixie/kernel';
import { z } from 'zod';

const cell = z.union([field.outsideText(), z.number(), z.boolean()]);

export const sheetValues = z.object({
  range: field.outsideText(),
  values: z.array(z.array(cell)).default([]),
});
