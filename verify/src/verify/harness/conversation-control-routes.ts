import { z } from 'zod';

// The control routes that send the conversation a message.
export const conversationControlRoutes = {
  sendUpload: {
    path: '/control/send-upload',

    // a file the user sends with a message, as its bytes in base64
    input: z.strictObject({
      name: z.string().min(1),
      mediaType: z.string().min(1),
      bytes: z.base64(),
      text: z.string().min(1),
    }),
    output: z.strictObject({ file: z.string() }),
  },
  postMessage: {
    path: '/control/post-message',
    input: z.strictObject({ text: z.string().min(1) }),
    output: z.strictObject({ messageID: z.string() }),
  },
} as const;
