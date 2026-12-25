import { z } from 'zod';

export const inputsField = z.record(z.string(), z.json());
