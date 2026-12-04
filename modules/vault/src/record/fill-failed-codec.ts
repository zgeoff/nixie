import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

const fieldSchema = z.object({
  element: z.string(),
  tag: z.string(),
  type: z.string().nullable(),
  name: z.string().nullable(),
  id: z.string().nullable(),
  autocomplete: z.string().nullable(),
  frameOrigin: z.string(),
  formAction: z.string().nullable(),
  isVisible: z.boolean(),
  role: z.string().nullable(),
  skipped: z.string().nullable(),
});

// What the report holds apart from its URL and the labels of its fields, which sit in the erasable
// fields because a page can put text there
const frameSchema = z.object({ origin: z.string(), isAllowed: z.boolean() });

const reportSchema = z.object({
  frames: z.array(frameSchema),
  fields: z.array(fieldSchema),
  error: z.string().nullable(),
});

// A fill that refused with a report, or that left the page where it was. The dump is the name of a
// file in the data folder, or null when the guest took none.
export const fillFailedCodec = defineRecordCodec(
  'account.fill_failed',
  z.object({
    tool: z.string(),
    account: z.string().nullable(),
    origin: z.string().nullable(),
    outcome: z.string(),
    report: reportSchema.nullable(),
    dump: z.string().nullable(),
  }),
);

// The report's URL, and the label of each field in the report's order
export const fillFailedFieldsSchema = z.object({
  url: z.string(),
  labels: z.array(z.string().nullable()),
});
