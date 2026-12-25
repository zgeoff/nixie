import { z } from 'zod';

// The parts of a Message that nixie reads, as
// https://www.twilio.com/docs/messaging/api/message-resource gives them. Twilio may leave out each field
// that is nullable here.
export const messageSchema = z.object({
  sid: z.string().nullable(),
  from: z.string().nullable(),
  body: z.string().nullable(),
  direction: z.string(),

  // RFC 2822 text in whole seconds. A message that Twilio still queues has no sent time.
  date_sent: z.string().nullable(),
  date_created: z.string().nullable(),
});

export type Message = z.output<typeof messageSchema>;
