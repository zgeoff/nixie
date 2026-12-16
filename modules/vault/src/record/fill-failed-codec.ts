import { defineRecordCodec } from '@heynixie/log/records';
import { fillStages } from '@heynixie/wire/computer';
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

// A fill that refused with a report, or that left the page where it was. A dump, when the guest took
// one, is the file that the record's sequence names in the data folder.
export const fillFailedCodec = defineRecordCodec(
  'account.fill_failed',
  z.object({
    tool: z.string(),
    account: z.string().nullable(),
    origin: z.string().nullable(),
    outcome: z.string(),

    // where a refused fill stopped; a fill that refused before the guest named its stage has none
    stoppedAt: z.enum(fillStages).nullable().exactOptional(),
    report: reportSchema.nullable(),
    hasDump: z.boolean(),
  }),
);

// The report's URL, and the label of each field in the report's order
export const fillFailedFieldsSchema = z.object({
  url: z.string(),
  labels: z.array(z.string().nullable()),
});
