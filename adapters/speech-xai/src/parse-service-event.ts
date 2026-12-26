import { z } from 'zod';

const serviceEvent = z.object({
  type: z.string(),
  response_id: z.string().optional(),
  item: z.object({ call_id: z.string().optional() }).optional(),
  item_id: z.string().optional(),
  response: z.object({ id: z.string(), status: z.string().optional() }).optional(),
  transcript: z.string().optional(),
  delta: z.string().optional(),
  name: z.string().optional(),
  arguments: z.string().optional(),
  call_id: z.string().optional(),
  error: z.object({ code: z.string().nullish() }).optional(),
});

export type ServiceEvent = z.infer<typeof serviceEvent>;

// Reads one message of the service. Its error goes to the log, so it never holds what the service sent.
export function parseServiceEvent(message: string | Uint8Array): ServiceEvent {
  if (typeof message !== 'string') {
    throw new TypeError('the service sent bytes where nixie asked for text');
  }

  const parsed = serviceEvent.safeParse(parseJSON(message));

  if (parsed.success) {
    return parsed.data;
  }

  const fields = parsed.error.issues.map((issue) => issue.path.join('.'));
  const named = fields.filter((field) => field !== '');

  if (named.length === 0) {
    throw new Error('the service sent JSON that is not an event');
  }

  throw new Error(`the service sent an event with an unreadable ${named.join(', ')}`);
}

function parseJSON(message: string): unknown {
  try {
    return JSON.parse(message);
  } catch {
    throw new Error('the service sent text that is not JSON');
  }
}
