import { z } from 'zod';

export const turnOutcomeSchema = z.enum([
  'finished',
  'stopped',
  'limit',
  'interrupted',
  'overflow',
]);

export type TurnOutcome = z.infer<typeof turnOutcomeSchema>;

export const modelAPIErrorSchema = z.enum([
  'rate_limit',
  'quota',
  'overloaded',
  'server_error',
  'billing',
  'account',
  'model_not_found',
  'unknown',
]);

export type ModelAPIErrorKind = z.infer<typeof modelAPIErrorSchema>;
