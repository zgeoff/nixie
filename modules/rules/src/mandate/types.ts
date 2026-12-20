import type { z } from 'zod';
import type { mandateInputSchema, mandateRefusalSchema, mandateStateSchema } from './constants.ts';

export type MandateInput = z.output<typeof mandateInputSchema>;

export type MandateRefusal = z.output<typeof mandateRefusalSchema>;

export type MandateState = z.output<typeof mandateStateSchema>;
