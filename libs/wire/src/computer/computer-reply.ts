import { z } from 'zod';
import { fillRoleSchema, screenBindingSchema } from './computer-request';

export const computerFailureReasons = [
  'stale_element',
  'page_changed',
  'navigation_refused',
  'cross_origin_submit',
  'tab_gone',
  'tab_limit',
  'filled_tab',
  'screen_changed',
  'use_run',
  'use_browser_open',
  'bad_point',
  'bad_keys',
  'no_file',
  'bad_path',
  'too_big',
  'disk_full',
  'no_download',
  'not_text',
  'failed',
] as const;

const outputSchema = z.strictObject({ text: z.string(), isCut: z.boolean() });
const isOk = z.literal(true);
const textSchema = z.string();
const numberSchema = z.number();

const pageBodySchema = z.strictObject({
  url: textSchema,
  status: numberSchema,
  title: textSchema,
  text: textSchema,
  links: z.array(textSchema),
});

// One CAPTCHA or human check a tab shows. A widget is one a solving service can answer, with the
// family the service names it, its sitekey and the address of the page it sits on; everything
// else, such as a full-page interstitial, is other.
const challengeSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('widget'),
    family: z.enum(['recaptcha_v2', 'turnstile']),
    siteKey: textSchema,
    pageURL: textSchema,
  }),
  z.strictObject({ kind: z.literal('other') }),
]);

export type ComputerChallenge = z.infer<typeof challengeSchema>;

const pageReplySchema = z.strictObject({
  kind: z.literal('page'),
  ok: isOk,
  tab: textSchema,
  page: pageBodySchema,
  isDiskNew: z.boolean(),

  // the CAPTCHA or human check the tab shows, found from its frames and markers alone, or null
  // when it shows none
  challenge: challengeSchema.nullable(),

  // why the page is a bot protection's answer in place of the site's, or null; the guest finds it
  // from the status, headers and body of the navigation that loaded the page
  blocked: textSchema.nullable(),
});

const screenshotReplySchema = z.strictObject({
  kind: z.literal('screenshot'),
  ok: isOk,
  tab: textSchema,
  url: textSchema,
  width: numberSchema,
  height: numberSchema,
  base64: textSchema,
  challenge: challengeSchema.nullable(),
});

const injectedReplySchema = z.strictObject({
  kind: z.literal('injected'),
  tab: textSchema,
});

const scrollReplySchema = z.strictObject({
  kind: z.literal('scroll'),
  ok: isOk,
  tab: textSchema,
  url: textSchema,
  width: numberSchema,
  height: numberSchema,
  isAtEnd: z.boolean(),
  base64: textSchema,
});

const focusSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('browser'), tab: textSchema, url: textSchema }),
  z.strictObject({ kind: z.literal('terminal') }),
  z.strictObject({ kind: z.literal('other') }),
]);

const tabURLReplySchema = z.strictObject({
  kind: z.literal('tab-url'),
  ok: isOk,
  url: textSchema,
});

// What a click on a control reaches: role is link for a plain web link, and href is where it points
const elementReplySchema = z.strictObject({
  kind: z.literal('element'),
  ok: isOk,
  element: z.strictObject({
    role: textSchema,
    href: textSchema.nullable(),
    isInForm: z.boolean(),
    hasClickHandler: z.boolean(),
  }),
});

const screenFocusReplySchema = z.strictObject({
  kind: z.literal('screen-focus'),
  ok: isOk,
  focus: focusSchema,
});

const desktopReplySchema = z.strictObject({
  kind: z.literal('desktop'),
  ok: isOk,
  width: numberSchema,
  height: numberSchema,
  focus: focusSchema,
  base64: textSchema,
});

// The picture after a screen scroll or act, with the window that has focus. The input has landed
// when this reply comes, so a picture that could not be taken leaves base64 out rather than fail
// the act.
const screenReplySchema = z.strictObject({
  kind: z.literal('screen'),
  ok: isOk,
  focus: focusSchema,
  base64: textSchema.optional(),
});

const screenTargetReplySchema = z.strictObject({
  kind: z.literal('screen-target'),
  ok: isOk,
  target: screenBindingSchema,

  // the desktop as the owner will see it on the card of a click, which only a click asks for
  base64: textSchema.optional(),
});

const takeoverBegunReplySchema = z.strictObject({ kind: z.literal('takeover-begun'), ok: isOk });

// The sites are scheme and host alone, in the order the browser showed them. The window's text is
// what computer.browser_read returns for a tab, or the terminal's visible lines. Another window
// gives its title, empty when no window has focus.
const takeoverNowSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('browser'), tab: textSchema, text: textSchema }),
  z.strictObject({ kind: z.literal('terminal'), text: textSchema }),
  z.strictObject({ kind: z.literal('other'), title: textSchema }),
]);

// An open tab by the guest's own ID, with its site, which is null for a page that is no web page
const takeoverTabSchema = z.strictObject({ tab: textSchema, origin: textSchema.nullable() });

const takeoverEndedReplySchema = z.strictObject({
  kind: z.literal('takeover-ended'),
  ok: isOk,
  origins: z.array(textSchema),

  // every tab open at the end, the ones a person opened in the hold included
  tabs: z.array(takeoverTabSchema),

  // true when the browser was closed and started again since the hold began
  isRestarted: z.boolean(),
  now: takeoverNowSchema,
});

const totalReplySchema = z.strictObject({
  kind: z.literal('total'),
  ok: isOk,

  // the total as `8.00 EUR`, or null when the page shows none
  pageTotal: textSchema.nullable(),
});

const originReplySchema = z.strictObject({
  kind: z.literal('origin'),
  ok: isOk,
  origin: textSchema,
  url: textSchema,
});

const fillFieldSchema = z.strictObject({
  element: textSchema,
  tag: textSchema,
  type: textSchema.nullable(),
  name: textSchema.nullable(),
  id: textSchema.nullable(),
  autocomplete: textSchema.nullable(),

  // the label text, its aria-label or its placeholder
  label: textSchema.nullable(),
  frameOrigin: textSchema,

  // the origin the field's form posts to
  formAction: textSchema.nullable(),
  isVisible: z.boolean(),

  // the role the guest gave it
  role: fillRoleSchema.nullable(),

  // why it got no role, such as 'form posts to another origin'
  skipped: textSchema.nullable(),
});

const fillFrameSchema = z.strictObject({ origin: textSchema, isAllowed: z.boolean() });

// What the guest saw when it looked for fields. It never holds a value, typed or filled.
const fillReportSchema = z.strictObject({
  url: textSchema,
  frames: z.array(fillFrameSchema),
  fields: z.array(fillFieldSchema),

  // for a guest that threw: what threw, with no value in it
  error: textSchema.nullable(),
});

// The files of a page dump, each as base64. The guest takes them from a copy of the page in which
// every input reads as dots.
const dumpSchema = z.strictObject({
  files: z.array(z.strictObject({ name: textSchema, base64: textSchema })),
});

const inspectedReplySchema = z.strictObject({
  kind: z.literal('inspected'),
  ok: isOk,
  report: fillReportSchema,

  // null unless the request asked for a dump
  dump: dumpSchema.nullable(),
});

const filledReplySchema = z.strictObject({
  kind: z.literal('filled'),
  ok: isOk,
  origin: textSchema,

  // the page after the submit, as an act's reply carries it
  page: pageBodySchema,
  filled: z.array(fillRoleSchema),
  isNavigated: z.boolean(),

  // true when the page after the submit holds a password field
  hasPasswordField: z.boolean(),

  // true when the page after the submit holds a card field
  hasCardField: z.boolean(),

  // the total the guest read just before the click, or null when it found none
  pageTotal: textSchema.nullable(),

  // whether a bank's check showed after the submit, and whether the page left it
  bankCheck: z.enum(['none', 'passed', 'timeout']),

  // set when the page stayed
  report: fillReportSchema.nullable(),
});

export const fillStages = ['checks', 'typing', 'click', 'after_click'] as const;

export const fillRefusalReasons = [
  'origin_mismatch',
  'no_field',
  'cross_origin_submit',
  'tab_gone',
  'stale_element',
  'page_changed',
  'total_changed',
  'failed',
] as const;

const fillRefusedReplySchema = z.strictObject({
  kind: z.literal('fill-refused'),
  ok: z.literal(false),
  reason: z.enum(fillRefusalReasons),
  origin: textSchema.nullable(),

  // true once a value may have reached a field, so the page may hold it
  hasFilled: z.boolean(),

  // where the fill stopped: in its checks before any value, while typing the values, at the guarded
  // press of the submit control, or after the press
  stoppedAt: z.enum(fillStages),

  // set for no_field, cross_origin_submit and failed
  report: fillReportSchema.nullable(),
});

const runBodySchema = z.strictObject({
  exitCode: numberSchema.nullable(),
  stdout: outputSchema,
  stderr: outputSchema,
  seconds: numberSchema,
  isDiskNew: z.boolean(),
});

const runReplySchema = z.strictObject({ kind: z.literal('run'), ok: isOk, run: runBodySchema });

const fileReplySchema = z.strictObject({
  kind: z.literal('file'),
  ok: isOk,
  name: textSchema,
  base64: textSchema,
  isDiskNew: z.boolean(),
});

const writtenReplySchema = z.strictObject({
  kind: z.literal('written'),
  ok: isOk,
  path: textSchema,
  bytes: numberSchema,
  isDiskNew: z.boolean(),
});

const clearedReplySchema = z.strictObject({ kind: z.literal('cleared'), ok: isOk });
const closedReplySchema = z.strictObject({ kind: z.literal('closed'), ok: isOk });

const failedReplySchema = z.strictObject({
  kind: z.literal('failed'),
  ok: z.literal(false),
  reason: z.enum(computerFailureReasons),
  message: textSchema.optional(),
});

export const computerReplySchema = z.discriminatedUnion('kind', [
  pageReplySchema,
  screenshotReplySchema,
  injectedReplySchema,
  scrollReplySchema,
  tabURLReplySchema,
  elementReplySchema,
  screenFocusReplySchema,
  desktopReplySchema,
  screenReplySchema,
  screenTargetReplySchema,
  takeoverBegunReplySchema,
  takeoverEndedReplySchema,
  runReplySchema,
  fileReplySchema,
  writtenReplySchema,
  clearedReplySchema,
  closedReplySchema,
  failedReplySchema,
  originReplySchema,
  totalReplySchema,
  inspectedReplySchema,
  filledReplySchema,
  fillRefusedReplySchema,
]);

export type ComputerReply = z.infer<typeof computerReplySchema>;

export type ComputerFailureReason = (typeof computerFailureReasons)[number];

export type TakeoverNow = z.infer<typeof takeoverNowSchema>;

export type TakeoverTab = z.infer<typeof takeoverTabSchema>;

export type ComputerFocus = z.infer<typeof focusSchema>;

export type ClickedElement = z.infer<typeof elementReplySchema>['element'];

export type FillReport = z.infer<typeof fillReportSchema>;

export type PageDump = z.infer<typeof dumpSchema>;

export type FillReply = z.infer<typeof filledReplySchema> | z.infer<typeof fillRefusedReplySchema>;

export type FillRefusalReason = (typeof fillRefusalReasons)[number];

export type FillStage = (typeof fillStages)[number];
