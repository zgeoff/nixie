import { z } from 'zod';

export const mailMessageInput = z
  .string()
  .describe(
    'The ID of a mail, as mail.list shows it or mail.send returned it, such as m4k8p2x7qa.',
  );
