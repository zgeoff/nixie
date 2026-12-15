import { z } from 'zod';

const limitsSchema = z.strictObject({
  bodyBytes: z.number(),
  timeoutMs: z.number(),
  redirects: z.number(),
  textBytes: z.number(),
  imageBytes: z.number(),
});

const clickSchema = z.strictObject({ kind: z.literal('click'), element: z.string() });

const fillSchema = z.strictObject({
  kind: z.literal('fill'),
  element: z.string(),
  value: z.string(),
});

const actSchema = z.discriminatedUnion('kind', [clickSchema, fillSchema]);
const stringListSchema = z.array(z.string());
const acts = z.array(actSchema);

const openSchema = z.strictObject({
  op: z.literal('open'),
  url: z.string(),
  limits: limitsSchema,
  deniedRanges: stringListSchema,
});

const navigateSchema = z.strictObject({
  op: z.literal('navigate'),
  tab: z.string(),
  url: z.string(),
  limits: limitsSchema,
  deniedRanges: stringListSchema,
});

const reloadSchema = z.strictObject({
  op: z.literal('reload'),
  tab: z.string(),
  limits: limitsSchema,
});

const readSchema = z.strictObject({
  op: z.literal('read'),
  tab: z.string(),
  mode: z.enum(['text', 'snapshot']),
});

// control is a control ID such as E12; without it the picture is the viewport
const screenshotSchema = z.strictObject({
  op: z.literal('screenshot'),
  tab: z.string(),
  control: z.string().optional(),
});

// to is 'up', 'down' or a control ID such as E12
const scrollSchema = z.strictObject({ op: z.literal('scroll'), tab: z.string(), to: z.string() });

// puts a solved widget's token into the page the tab shows
const injectSolutionSchema = z.strictObject({
  op: z.literal('injectSolution'),
  tab: z.string(),
  token: z.string(),
});

// Reads the address a tab holds, with no page text, for the decision about a call that names it
const tabURLSchema = z.strictObject({ op: z.literal('tabURL'), tab: z.string() });

// Reads what a click on a numbered control of a tab would reach
const elementSchema = z.strictObject({
  op: z.literal('element'),
  tab: z.string(),
  element: z.string(),
});

// Reads the window that has focus, with no picture, for the decision about a desktop call
const screenFocusSchema = z.strictObject({ op: z.literal('screenFocus') });

const actRequestSchema = z.strictObject({
  op: z.literal('act'),
  tab: z.string(),
  expectURL: z.string(),
  acts,
  submit: z.boolean(),
});

// Reads the live origin and URL of a tab's top frame, for the decision about an account call
const originSchema = z.strictObject({ op: z.literal('origin'), tab: z.string() });

// Looks for the fields of a sign-in form and reports the role it would give each. It fills nothing
// and reads no secret.
const inspectSchema = z.strictObject({
  op: z.literal('inspect'),
  tab: z.string(),
  kind: z.enum(['password', 'card']),

  // true asks for the page dump of the tab beside the report
  isDump: z.boolean(),
});

export const cardFillRoles = ['card_number', 'card_expiry', 'card_code'] as const;

export const fillRoles = [
  'username',
  'email',
  'password',
  'current_password',
  'new_password',
  ...cardFillRoles,
] as const;

export const fillRoleSchema = z.enum(fillRoles);

// The server sends it over the guest's private channel; no tool sends or reads it. The guest fills
// each role it finds, then clicks the submit control, and refuses it all when the live page is not
// the one the server read.
const fillValueSchema = z.strictObject({ role: fillRoleSchema, value: z.string() });

const fillRequestSchema = z.strictObject({
  op: z.literal('fill'),
  tab: z.string(),
  expectOrigin: z.string(),
  expectURL: z.string(),
  fields: z.array(fillValueSchema),

  // expectTotal is the total the call was prepared on, which the guest compares with the page's
  // total just before the click of a card fill; null means the page showed none, so a total that
  // appears by the click cancels it. A fill with no card part clicks with no total check.
  submit: z.strictObject({ element: z.string(), expectTotal: z.string().nullable() }),
});

// Reads the checkout's total and currency from the page, as `8.00 EUR`, or null when the page
// shows none or shows one that names no single currency
const totalSchema = z.strictObject({ op: z.literal('total'), tab: z.string() });

// The window a screen act binds to. tab is the guest's own tab ID, and url the page that tab holds.
export const screenBindingSchema = z.strictObject({
  windowID: z.string(),
  kind: z.enum(['browser', 'terminal', 'other']),
  tab: z.string().optional(),
  url: z.string().optional(),
});

const screenActSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('click'),
    x: z.number(),
    y: z.number(),
    button: z.enum(['left', 'right']),
  }),
  z.strictObject({ kind: z.literal('text'), text: z.string().max(1000) }),
  z.strictObject({ kind: z.literal('keys'), keys: z.string() }),
]);

// The whole desktop's picture
const desktopShotSchema = z.strictObject({ op: z.literal('desktopShot') });

// by is wheel steps: positive scrolls down, negative up
const screenScrollSchema = z.strictObject({
  op: z.literal('screenScroll'),
  x: z.number(),
  y: z.number(),
  by: z.number(),
});

// Reads the window a screen act would land on: the one under a click's point, or the focused one
// for typing. The guest refuses an act it would never run, so the owner is not asked about it.
const screenBindSchema = z.strictObject({ op: z.literal('screenBind'), act: screenActSchema });

// Runs a screen act when the window it lands on is still the bound one
const screenActRequestSchema = z.strictObject({
  op: z.literal('screenAct'),
  binding: screenBindingSchema,
  act: screenActSchema,
});

// A hold on the desktop begins: the guest starts a list of the sites the browser shows
const takeoverBeginSchema = z.strictObject({ op: z.literal('takeoverBegin') });

// A hold on the desktop ends: the guest answers with the sites the browser showed and the window in
// focus, and stops the list
const takeoverEndSchema = z.strictObject({ op: z.literal('takeoverEnd') });

// Clears the cookies and the storage that each origin holds in the browser profile, as the forget
// of an account entry does
const clearSiteSchema = z.strictObject({ op: z.literal('clearSite'), origins: stringListSchema });
const closeSchema = z.strictObject({ op: z.literal('close'), tab: z.string() });

const downloadSchema = z.strictObject({
  op: z.literal('download'),
  tab: z.string(),
  element: z.string(),
});

const runSchema = z.strictObject({
  op: z.literal('run'),
  argv: stringListSchema,
  timeoutSeconds: z.number(),
});

const readFileSchema = z.strictObject({ op: z.literal('readFile'), path: z.string() });

// the bytes in base64
const writeFileSchema = z.strictObject({
  op: z.literal('writeFile'),
  path: z.string(),
  base64: z.string(),
});

export const computerRequestSchema = z.discriminatedUnion('op', [
  openSchema,
  navigateSchema,
  reloadSchema,
  readSchema,
  screenshotSchema,
  scrollSchema,
  injectSolutionSchema,
  tabURLSchema,
  elementSchema,
  screenFocusSchema,
  desktopShotSchema,
  screenScrollSchema,
  screenBindSchema,
  screenActRequestSchema,
  takeoverBeginSchema,
  takeoverEndSchema,
  actRequestSchema,
  originSchema,
  totalSchema,
  inspectSchema,
  fillRequestSchema,
  clearSiteSchema,
  closeSchema,
  downloadSchema,
  runSchema,
  readFileSchema,
  writeFileSchema,
]);

export type ComputerRequest = z.infer<typeof computerRequestSchema>;

export type ComputerAct = z.infer<typeof actSchema>;

export type ScreenBinding = z.infer<typeof screenBindingSchema>;

export type ScreenAct = z.infer<typeof screenActSchema>;

export type FillRole = z.infer<typeof fillRoleSchema>;
