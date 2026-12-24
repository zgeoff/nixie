import { z } from 'zod';

export const runMeter = z.enum(['turns', 'dollars', 'unpriced', 'no-price', 'limits-damaged']);
