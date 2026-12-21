import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { RUN_SUBJECT_TYPE } from '../constants.ts';

// The refusal every code operation shares with today's results: a sentence for the model.
export const codeRefused = z.object({ kind: z.literal('refused'), message: z.string() });
export const notFound = z.object({ kind: z.literal('not-found') });
export const runID = field.id(RUN_SUBJECT_TYPE);
