import { z } from 'zod';

// The same shape as the log's JSON object, which a lib cannot import, so a value that parses here
// can be stored in a record as it is.
export const jsonObjectSchema = z.record(z.string(), z.json());

export type JSONObject = z.output<typeof jsonObjectSchema>;
