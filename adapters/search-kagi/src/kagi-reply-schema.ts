import { z } from 'zod';

// The parts that nixie reads of an answer of Kagi's Search API
// (https://kagi.com/api/docs/openapi/search).
const result = z.object({
  url: z.string(),
  title: z.string(),
  snippet: z.string().nullish(),
  time: z.string().nullish(),
});

const data = z.object({ search: z.array(result).default([]) });

export const kagiReplySchema = z.object({ data });
