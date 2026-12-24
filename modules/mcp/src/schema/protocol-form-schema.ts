import { z } from 'zod';

export const protocolFormSchema = z.enum(['current', 'older']);
