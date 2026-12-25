import { z } from 'zod';
import { noteFields } from './note-fields.ts';

export const brokenLinksInput = z.strictObject({ showPrivate: noteFields.showPrivate });

export type BrokenLinksInput = z.infer<typeof brokenLinksInput>;
