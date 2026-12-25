import { field } from '@heynixie/kernel';
import { z } from 'zod';

export const listLinkingInput = z.strictObject({ subject: field.subject() });

export type ListLinkingInput = z.infer<typeof listLinkingInput>;
