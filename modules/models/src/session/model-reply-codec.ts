import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';
import { modelFieldsShape } from './model-fields-shape';

const sequencesSchema = z.array(z.int().nonnegative());

export const modelReplyCodec = defineRecordCodec(
  'model.reply',
  z.object({
    ...modelFieldsShape,
    messageID: z.string(),

    // the step run that wrote the reply live, which a void names; older replies carry none
    runID: z.string().exactOptional(),

    // A rerun after cleanup skips inbox records answered by a saved reply. Progress text
    // alongside tool calls leaves the work open.
    readSequences: sequencesSchema.exactOptional(),

    // an older reply carries the turn's thinking tokens, and a newer turn end carries them
    thinkingTokens: z.int().nonnegative().exactOptional(),
  }),
);
