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
const isClock = z.literal(true).exactOptional();
const marks = z.strictObject(turnMarksShape);

// the tool_result record, and whether the settled result ends the turn
const result = sequence;
const endsTurn = z.literal(true).exactOptional();

// the first record whose images still go to the model
const from = sequence;

// Each member is strict, so no string a guest wrote can ride in the payload, and no member holds a
// field of another.
export const inputAddedPayloadSchema = z.discriminatedUnion('source', [
  z.strictObject({ ...modelFieldsShape, source: z.literal('inbox'), read, marks, isClock }),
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
      isClock,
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

// The marker the host wrote beside an image of an inbox record, by the image's place among the
// record's images. A cut keeps this marker, and reads no text that a tool or a person wrote.
const shownMarkerSchema = z.object({ place: sequence, text: z.string() });

export const inputAddedFieldsSchema = z.object({
  messages: inputMessageSchema.array(),
  markers: shownMarkerSchema.array().default([]),
});

const skillSightingSchema = z.object({ name: z.string(), skillHash: z.string() });

export const toolFieldsSchema = z.object({
  messages: z.tuple([resultMessageSchema]),
  skillsShown: z.array(skillSightingSchema).exactOptional(),
});

// One marker for each image the record leaves out: the record that holds the image, and the
// image's place among that record's images.
const markerSchema = z.object({ record: sequence, place: sequence, text: z.string() });

export const imagesFieldsSchema = z.object({
  messages: z.tuple([]),
  markers: markerSchema.array(),
});
