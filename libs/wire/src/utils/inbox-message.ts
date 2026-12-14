import { z } from 'zod';
import { imageMediaTypes } from './image-media-types';
import { loopTurnProfileSchema } from './loop-turn-profile';

const inboxImageSchema = z
  .object({
    marker: z.string(),
    mediaType: z.enum(imageMediaTypes),
    data: z.base64(),
  })
  .readonly();

export type InboxImage = z.infer<typeof inboxImageSchema>;

const inboxMessageSchema = z
  .object({
    uuid: z.uuid(),
    text: z.string(),
    images: z.array(inboxImageSchema).readonly().optional(),
  })
  .readonly();

export type InboxMessage = z.infer<typeof inboxMessageSchema>;

const turnProfileSchema = loopTurnProfileSchema;

export type TurnProfile = z.infer<typeof turnProfileSchema>;
