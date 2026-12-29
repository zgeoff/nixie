import { z } from 'zod';

export const DEFAULT_WAKE_LIMIT = 20;
export const WAKE_LIMIT_TIMES = z.int().min(1).max(1000);
