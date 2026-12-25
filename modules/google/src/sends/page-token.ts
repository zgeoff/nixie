import { z } from 'zod';

// Google's own name for the next page of a list. The assistant hands it back as it came, so it holds
// nothing that nixie's marks of outside words use.
export const pageToken = z.string().regex(/^[^\s<>"&]{1,4000}$/u, 'pass the next value as it came');
