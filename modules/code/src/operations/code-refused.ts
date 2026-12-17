import { meaning } from '@heynixie/kernel';
import { z } from 'zod';
import { FILE_SUBJECT_TYPE, RUN_SUBJECT_TYPE } from '../constants.ts';

// The refusal every code operation shares with today's results: a sentence for the model.
export const codeRefused = z.object({ kind: z.literal('refused'), message: z.string() });
export const notFound = z.object({ kind: z.literal('not-found') });
export const damaged = z.object({ kind: z.literal('damaged'), message: z.string() });
export const runID = meaning.id(RUN_SUBJECT_TYPE);
export const fileID = meaning.id(FILE_SUBJECT_TYPE);
