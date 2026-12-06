import { z } from 'zod';

export const textInput = z
  .string()
  .describe('The ID of the text, as phone.list or a wake shows it, such as x7k2m9p4qa.');
