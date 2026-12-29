import { z } from 'zod';

const control = z.object({
  control: z.string(),
  role: z.string(),
  name: z.string(),
  value: z.string().nullable(),
  address: z.string().nullable(),
  isPlainLink: z.boolean(),
  frame: z.string(),
  frameIndex: z.int().positive().exactOptional(),
  takesPassword: z.boolean(),
  depth: z.int().default(0),
  form: z.int().default(-1),
  postsTo: z.string().nullable().exactOptional(),
  point: z.object({ x: z.number(), y: z.number() }).nullable(),
});

const pageField = z.object({
  control: z.string(),
  role: z.string().nullable(),
  origin: z.string(),
  depth: z.int(),
  postsTo: z.string().nullable(),
  form: z.int().default(-1),
  skipped: z.string().nullable(),
});

const total = z.object({
  control: z.string(),
  text: z.string(),
  amount: z.string(),
  currency: z.string().nullable(),
});

const origins = z.array(z.string());

// The window in front of a view of the whole screen.
const frontWindow = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('browser'),
    tab: z.string(),
    page: z.int(),
    address: z.string(),
    title: z.string(),

    // the row where the page begins, below the tabs and the address bar, which an older view
    // doesn't say
    pageTop: z.number().nullable().exactOptional(),
  }),
  z.object({ kind: z.literal('terminal') }),
  z.object({
    kind: z.literal('other'),
    window: z.string(),
    title: z.string(),

    // whether it is a browser window that shows no tab, which takes no act
    isBrowser: z.boolean().exactOptional(),
  }),
]);

export type FrontWindow = z.infer<typeof frontWindow>;

// What a view keeps sealed, beside the files with its words and its picture.
export const viewPayload = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('page'),
    address: z.string(),
    title: z.string(),
    controls: z.array(control),
    fields: z.array(pageField),
    total: total.nullable(),

    // the origins of the frames whose words the view holds, which an older view doesn't say
    frames: origins.exactOptional(),
  }),
  z.object({ kind: z.literal('screen'), front: frontWindow }),
]);

export type ViewPayload = z.infer<typeof viewPayload>;
