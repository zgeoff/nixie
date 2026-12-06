import { z } from 'zod';

const tab = z
  .string()
  .min(1)
  .describe('The ID of an open tab, as computer.browser_open returns it, such as t1.');

const element = z
  .string()
  .min(1)
  .describe('The ID of a control, as computer.browser_read in snapshot mode marks it, such as E4.');

const path = z
  .string()
  .min(1)
  .describe(
    'The path of the file, under ~/files or relative to it, such as notes/plan.md or ' +
      '~/files/downloads/report.pdf.',
  );

export const computerInputSchema = { tab, element, path };
