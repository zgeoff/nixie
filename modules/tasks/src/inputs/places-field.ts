import { z } from 'zod';

export const placesField = z.array(z.string());
