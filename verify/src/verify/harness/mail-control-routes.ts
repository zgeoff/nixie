import { z } from 'zod';

const mailAnswerSchema = z.enum(['taken', 'taken-in-silence', 'lost-in-silence']);

const handedMailSchema = z.strictObject({
  messageID: z.string(),
  to: z.array(z.string()),
  subject: z.string(),
  text: z.string(),

  // how often the service took it for delivery
  deliveries: z.int().nonnegative(),
});

// The control routes of the stand-in for the mail service.
export const mailControlRoutes = {
  deliverMail: {
    path: '/control/deliver-mail',
    input: z.strictObject({
      from: z.string().min(1),
      subject: z.string(),
      text: z.string().optional(),
      html: z.string().optional(),
      attachment: z.strictObject({ name: z.string().min(1), words: z.string() }).optional(),

      // whether it answers the newest mail that nixie sent
      reply: z.boolean().optional(),
    }),
    output: z.strictObject({ messageID: z.string() }),
  },
  answerSends: {
    path: '/control/answer-sends',
    input: z.strictObject({ as: mailAnswerSchema }),
    output: z.strictObject({ as: mailAnswerSchema }),
  },
  mailService: {
    path: '/control/mail-service',
    input: z.strictObject({}),

    // what connects the stand-in's mailbox, and each mail that nixie sent there, oldest first
    output: z.strictObject({
      address: z.string(),
      token: z.string(),
      sent: z.array(handedMailSchema),
    }),
  },
} as const;
