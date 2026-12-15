import { defineRecordCodec } from '@heynixie/log/records';
import { inputMessageSchema, toolDeclarationSchema } from '@heynixie/wire/loop';
import { z } from 'zod';
import { modelFieldsShape } from '../session/model-fields-shape';

const versionSchema = z.int().nonnegative();

// The start of a transcript. Each image in its messages is an attachment of the record, in the
// order of the image blocks.
export const modelTranscriptOpenedCodec = defineRecordCodec(
  'model.transcript_opened',
  z.object({
    ...modelFieldsShape,
    reason: z.enum(['first', 'compaction', 'forget', 'definitions', 'profile', 'age', 'overflow']),

    // the sequence of the summary record the transcript opens with
    summary: z.int().nonnegative().nullable(),
    surroundingsVersion: z.exactOptional(versionSchema),

    // a random UUID that the host makes for this transcript
    cacheKey: z.uuid(),
    systemHash: z.hash('sha256'),

    // the hash of the tool list with no tool's deferred flag, as the input serializer writes it
    toolsHash: z.hash('sha256'),
  }),
);

export const transcriptOpenedFieldsSchema = z.object({
  system: z.string(),
  tools: toolDeclarationSchema.array(),
  messages: inputMessageSchema.array(),
});
