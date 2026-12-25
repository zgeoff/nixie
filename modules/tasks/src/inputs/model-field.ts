import { z } from 'zod';

export const modelField = z.string().trim().min(1);
