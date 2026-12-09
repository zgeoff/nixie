import { defineRecordCodec } from '@heynixie/log/records';
import { inputMessageSchema } from '@heynixie/wire/loop';
import { z } from 'zod';
import { modelFieldsShape } from '../session/model-fields-shape';
import { turnMarksShape } from '../session/model-turn-ended-codec';

const sequence = z.int().nonnegative();

// `${sequence of the model.message}:${the call's place in it}`
const callKeySchema = z.string().regex(/^\d+:\d+$/u);

// Each member is strict, so no string a guest wrote can ride in the payload.
const sourceSchema = z.discriminatedUnion('kind', [
  // every inbox record that this one record renders, and the marks that rendering it set
  z.strictObject({
    kind: z.literal('inbox'),
    read: sequence.array(),
    marks: z.strictObject(turnMarksShape),
  }),

  // the tool_result record, and whether the settled result ends the turn
  z.strictObject({
    kind: z.literal('tool'),
    callKey: callKeySchema,
    result: sequence,
    endsTurn: z.literal(true).exactOptional(),
  }),

  // the sentence that goes with an images record
  z.strictObject({ kind: z.literal('notice') }),

  // the first record whose images still go to the model
  z.strictObject({ kind: z.literal('images'), from: sequence }),
]);

// One input a transcript gains after its opening. Each image in its messages is an attachment of
// the record, in block order, so 2 equal images in one record stay 2.
export const modelInputAddedCodec = defineRecordCodec(
  'model.input_added',
  z.object({ ...modelFieldsShape, source: sourceSchema }),
);

// On an images record, one marker for each image it leaves out: the record that holds the image,
// and the image's place among that record's images.
const markerSchema = z.object({ record: sequence, place: sequence, text: z.string() });

// `messages` is empty on an images record.
export const inputAddedFieldsSchema = z.object({
  messages: inputMessageSchema.array(),
  markers: markerSchema.array().exactOptional(),
});
