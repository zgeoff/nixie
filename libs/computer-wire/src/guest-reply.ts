import { z } from 'zod';
import { fieldRole } from './page/field-role.ts';
import { front } from './page/front.ts';
import { picture } from './page/picture.ts';

const controlSchema = z.strictObject({
  // E4, which holds until the page is read again
  control: z.string(),

  // link, button, file, textbox, combobox, checkbox, radio, tab or menuitem
  role: z.string(),
  name: z.string(),

  // What the control shows, left null for a password and a card.
  value: z.string().nullable(),

  // Where a link leads.
  address: z.string().nullable(),

  // Whether a press only follows the link: its address is in the page and no script handles it.
  isPlainLink: z.boolean(),

  // the address of the page or the frame that holds it
  frame: z.string(),
  frameIndex: z.int().positive().exactOptional(),
  takesPassword: z.boolean(),

  // 0 in the page itself, and 1 in a frame directly in it
  depth: z.number().int().nonnegative(),

  // the place of its form among the forms of that page or frame, or -1 in none
  form: z.number().int(),
  postsTo: z.string().nullable().exactOptional(),

  // Its middle in the window, from 0 to 1 across and down, or null when it is out of view.
  point: z.strictObject({ x: z.number(), y: z.number() }).nullable(),
});

export type PageControl = z.infer<typeof controlSchema>;

const fieldSchema = z.strictObject({
  control: z.string(),
  role: fieldRole.nullable(),

  // of the frame that holds it
  origin: z.string(),

  // 0 in the page, and 1 in a frame directly in it
  depth: z.number().int(),

  // the origin that its form posts to
  postsTo: z.string().nullable(),

  // the place of its form, as a control has it
  form: z.number().int(),

  // why it takes no role
  skipped: z.string().nullable(),
});

export type PageField = z.infer<typeof fieldSchema>;

const totalSchema = z.strictObject({
  control: z.string(),
  text: z.string(),
  amount: z.string(),
  currency: z.string().nullable(),
});

export type PageTotal = z.infer<typeof totalSchema>;

// A page that wants proof of a person. A widget is one that a solver may answer.
const challengeSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('widget'), family: z.string(), siteKey: z.string() }),
  z.strictObject({ kind: z.literal('other') }),
]);

export type PageChallenge = z.infer<typeof challengeSchema>;

const pageSchema = z.strictObject({
  tab: z.string(),

  // how many documents the tab has shown, this one included
  page: z.number().int(),
  address: z.string(),

  // The HTTP status that the page came with. Null when the guest saw no answer for it, as for a tab
  // that a person opened.
  status: z.number().int().nullable(),
  title: z.string(),

  // The page's words, with each control's place marked by CONTROL_OPEN, its name and CONTROL_CLOSE.
  text: z.string(),
  controls: z.array(controlSchema),
  fields: z.array(fieldSchema),
  total: totalSchema.nullable(),
  challenge: challengeSchema.nullable(),

  // The origin of every frame that the page held while it was read, nested ones too, each once.
  frames: z.array(z.string()),

  // why a site's bot protection answered in place of the page
  blocked: z.string().nullable(),
  picture: picture.nullable(),
});

export type GuestPage = z.infer<typeof pageSchema>;

// What stopped a request.
const STOP_REASONS = [
  // the tab closed
  'gone',

  // the tab left the page, or the control is gone or reads differently
  'changed',

  // the form posts to another origin

  // nixie's scan kept the page's request in
  'scan',

  // the site didn't answer
  'unreachable',

  // another window or page is in front
  'moved',

  // where a click or a key would land
  'terminal',
  'address-bar',

  // a card field of the page holds what nixie typed, so the page gives no picture and takes no act
  'card-held',

  // past the size limit
  'too-large',

  // no such file
  'missing',

  // the path leaves the desktop's folder
  'outside',
  'too-many-tabs',
  'unknown-keys',
  'no-download',

  // the desktop's disk took no more
  'disk-full',

  // the kernel stopped a process of the desktop for memory meanwhile
  'out-of-memory',
  'failed',
] as const;

export type StopReason = (typeof STOP_REASONS)[number];

const outputSchema = z.strictObject({ text: z.string(), isCut: z.boolean() });

const fillStopSchema = z.strictObject({
  kind: z.enum(['site', 'control', 'expect', 'submit', 'changed']),
  control: z.string().optional(),
});

const openTabSchema = z.strictObject({
  tab: z.string(),

  // null for a page that is no web page
  origin: z.string().nullable(),
});

const names = z.array(z.string());
const exitCode = z.number().int().nullable();

export const guestReply = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('page'),
    page: pageSchema,

    // For a scroll, whether it reached the end.
    isAtEnd: z.boolean().nullable(),
    front,
  }),
  z.strictObject({
    kind: z.literal('picture'),
    picture,
    front,

    // The origin of the page and of every frame that it held meanwhile, each once.
    shown: names,
  }),
  z.strictObject({
    kind: z.literal('downloaded'),

    // the origin that the file came from in the end, or the text `null` for one that a page made
    from: z.string(),

    // under the desktop's folder
    path: z.string(),
    bytes: z.number().int(),
    page: pageSchema,
    front,
  }),

  // The picture is null when it failed after the input had landed, or when a browser window is in front
  // and the guest can't tell which page it shows.
  z.strictObject({
    kind: z.literal('screen'),
    picture: picture.nullable(),
    front,

    // The origin of every page and frame that a browser window showed meanwhile, and of each tab
    // behind, whose title shows. Each once.
    shown: names,
  }),
  z.strictObject({
    kind: z.literal('ran'),

    // null for a command that its time limit or a signal ended
    exitCode,
    hasTimedOut: z.boolean(),
    stdout: outputSchema,
    stderr: outputSchema,
    seconds: z.number(),
  }),
  z.strictObject({ kind: z.literal('file'), base64: z.string() }),
  z.strictObject({ kind: z.literal('done') }),
  z.strictObject({
    kind: z.literal('handed-back'),

    // the sites shown meanwhile, each once, in the order the browser showed them
    origins: names,
    tabs: z.array(openTabSchema),
    hasRestarted: z.boolean(),
    front,

    // The words of the page in front, or the last lines that the terminal shows when it is in front.
    // Empty for another window.
    text: z.string(),

    // The origins of the page and the frames that may have given those words, each once.
    frames: names,
  }),
  z.strictObject({
    kind: z.literal('typed-secrets'),

    // null when it filled everything and pressed the submit
    stoppedAt: fillStopSchema.nullable(),

    // from the first key typed
    hasFilled: z.boolean(),

    // The words of the page after, when it is still on the site that was filled, without those of a
    // frame of another site.
    text: z.string().nullable(),
  }),
  z.strictObject({
    kind: z.literal('landing'),
    origin: z.string(),
    address: z.string(),
    hasMoved: z.boolean(),
    hasPasswordField: z.boolean(),
    hasCardField: z.boolean(),
    bankCheck: z.enum(['none', 'passed', 'timeout']),
    text: z.string().exactOptional(),
  }),
  z.strictObject({
    kind: z.literal('stopped'),
    reason: z.enum(STOP_REASONS),

    // Whether the page, the screen or a file may have changed all the same.
    mayHaveActed: z.boolean(),
    front: front.nullable(),

    // What the browser called a page that never came. It never holds the address.
    error: z
      .string()
      .regex(/^(?:net::ERR_[A-Z0-9_]+|Timeout \d+ms exceeded)$/u)
      .optional(),
  }),
]);

export type GuestReply = z.infer<typeof guestReply>;
