import { z } from 'zod';

export const namesField = z.array(z.string());
