import { defineRecordCodec } from '@heynixie/log/records';
import { inputMessageSchema, resultMessageSchema } from '@heynixie/wire/loop';
import { z } from 'zod';
import { modelFieldsShape } from '../session/model-fields-shape';
import { turnMarksShape } from '../session/model-turn-ended-codec';

const sequence = z.int().nonnegative();

// `${sequence of the model.message}:${the call's place in it}`
const callKeySchema = z.string().regex(/^\d+:\d+$/u);

// every inbox record that this one record renders, and the marks that rendering it set
const read = sequence.array();
const marks = z.strictObject(turnMarksShape);

// the tool_result record, and whether the settled result ends the turn
const result = sequence;
const endsTurn = z.literal(true).exactOptional();

// the first record whose images still go to the model
const from = sequence;

// Each member is strict, so no string a guest wrote can ride in the payload, and no member holds a
// field of another.
export const inputAddedPayloadSchema = z.discriminatedUnion('source', [
  z.strictObject({ ...modelFieldsShape, source: z.literal('inbox'), read, marks }),
  z.strictObject({
    ...modelFieldsShape,
    source: z.literal('tool'),
    callKey: callKeySchema,
    result,
    endsTurn,
  }),

  // the sentence that goes with an images record
  z.strictObject({ ...modelFieldsShape, source: z.literal('notice') }),
  z.strictObject({ ...modelFieldsShape, source: z.literal('images'), from }),
]);

// One input a transcript gains after its opening. Each image in its messages is an attachment of
// the record, in block order, so 2 equal images in one record stay 2.
export const modelInputAddedCodec = defineRecordCodec(
  'model.input_added',
  z
    .object({
      ...modelFieldsShape,
      source: z.enum(['inbox', 'tool', 'notice', 'images']),
      read: read.exactOptional(),
      marks: marks.exactOptional(),
      callKey: callKeySchema.exactOptional(),
      result: result.exactOptional(),
      endsTurn,
      from: from.exactOptional(),
    })
    .superRefine((payload, ctx) => {
      for (const issue of inputAddedPayloadSchema.safeParse(payload).error?.issues ?? []) {
        ctx.addIssue({ ...issue });
      }
    }),
);

// The fields of an inbox or a notice record.
export const inputAddedFieldsSchema = z.object({ messages: inputMessageSchema.array() });

// A tool record holds its call's result, so a call with a record is a call with an answer.
export const toolFieldsSchema = z.object({ messages: z.tuple([resultMessageSchema]) });

// One marker for each image the record leaves out: the record that holds the image, and the
// image's place among that record's images.
const markerSchema = z.object({ record: sequence, place: sequence, text: z.string() });

export const imagesFieldsSchema = z.object({
  messages: z.tuple([]),
  markers: markerSchema.array(),
});
