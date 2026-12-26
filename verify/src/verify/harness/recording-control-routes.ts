import { z } from 'zod';

// The field of a scripted reply, and of a task's first turn, that asks about a recording before the
// reply.
export const askRecordingFields = {
  askRecording: z
    .strictObject({
      question: z.string().min(1),

      // absent, the ID is that of the last file the model was shown
      fileID: z.string().min(1).optional(),
      from: z.string().min(1).optional(),
      to: z.string().min(1).optional(),
    })
    .optional(),
};

const heardQuestionSchema = z.strictObject({
  model: z.string(),
  prompt: z.string(),
  from: z.string().nullable(),
  to: z.string().nullable(),
  bytes: z.int().nonnegative(),
});

// The routes that say what the stand-in for the service that listens answers, and read what it heard.
export const recordingControlRoutes = {
  answerRecording: {
    path: '/control/answer-recording',
    input: z.strictObject({ text: z.string().min(1) }),
    output: z.strictObject({ text: z.string() }),
  },
  listenerReceived: {
    path: '/control/listener-received',
    input: z.strictObject({}),

    // each question that reached the stand-in, oldest first
    output: z.strictObject({ questions: z.array(heardQuestionSchema) }),
  },
} as const;
