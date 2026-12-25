import { z } from 'zod';

const pageError = z.object({ shownID: z.string(), message: z.string() });

export type DrawnPageError = z.infer<typeof pageError>;

// What the pages of a screen reported while it was drawn.
export const drawnPageErrors = z.array(pageError);
