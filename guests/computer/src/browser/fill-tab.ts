import type { ComputerReply, ComputerRequest, FillReport, FillRole } from '@heynixie/wire/computer';
import type { Frame, Page } from 'playwright-core';
import { toSelector } from './act-on-tab';
import type { FrameFields, RoleAssignment } from './pick-field-roles';
import { pickFieldRoles } from './pick-field-roles';
import { readFrameFields, readSubmitFacts, toOrigin } from './read-frame-fields';
import { readTabPage } from './read-tab-page';
import type { Tab } from './types';

type FillRequest = Extract<ComputerRequest, { op: 'fill' }>;

// Fills the roles a sign-in form holds and presses its submit control, in one action. Any refusal
// leaves the page as it was. No report, error text or log holds a value.
export async function fillTab(id: string, tab: Tab, request: FillRequest): Promise<ComputerReply> {
  const page = tab.page;
  const liveURL = page.url();
  const liveOrigin = toOrigin(liveURL);

  if (liveOrigin !== request.expectOrigin) {
    return refuse('origin_mismatch', liveOrigin, null);
  }

  if (liveURL !== request.expectURL) {
    return refuse('page_changed', liveOrigin, null);
  }

  try {
    return await runFill(id, tab, request, liveOrigin);
  } catch (error) {
    const name = error instanceof Error ? error.name : 'Error';

    return refuse('failed', liveOrigin, {
      url: liveURL,
      frames: [],
      fields: [],
      error: `the fill threw ${name}`,
    });
  }
}

type FillReply = Extract<ComputerReply, { kind: 'filled' | 'fill-refused' }>;

function refuse(
  reason: Extract<ComputerReply, { kind: 'fill-refused' }>['reason'],
  origin: string | null,
  report: FillReport | null,
): FillReply {
  return { kind: 'fill-refused', ok: false, reason, origin, report };
}

const actionTimeoutMs = 10_000;

async function runFill(
  id: string,
  tab: Tab,
  request: FillRequest,
  origin: string,
): Promise<ComputerReply> {
  const page = tab.page;
  const selector = toSelector(request.submit.element);

  const submit = await readSubmitFacts(page, selector);

  if (submit === null) {
    return refuse('stale_element', origin, null);
  }

  const frames = await readFrameFields(page);

  const roles = expandRoles(request.fields.map((field) => field.role));

  const picked = pickFieldRoles({
    url: page.url(),
    topOrigin: origin,
    frames,
    roles,
    submit: { formKey: submit.formKey },
  });

  if (submit.formAction !== null && submit.formAction !== origin) {
    return refuse('cross_origin_submit', origin, picked.report);
  }

  if (picked.assignments.length === 0) {
    return refuse('no_field', origin, picked.report);
  }

  await fillAssignments(page, picked.assignments, request.fields);

  await page.evaluate('window.__nixieFill = 1');
  await page.locator(selector).click({ timeout: actionTimeoutMs });

  return readAfter(id, tab, {
    origin,
    expectURL: request.expectURL,
    filled: [...new Set(picked.assignments.map((assignment) => assignment.role))],
  });
}

// A site may take its email where the caller named a username, and the other way round
function expandRoles(roles: readonly FillRole[]): readonly FillRole[] {
  const set = new Set(roles);

  if (set.has('username') || set.has('email')) {
    set.add('username');
    set.add('email');
  }

  return [...set];
}

async function fillAssignments(
  page: Page,
  assignments: readonly RoleAssignment[],
  values: FillRequest['fields'],
): Promise<void> {
  const frames = page.frames();

  for (const assignment of assignments) {
    const frame = frames[assignment.frameIndex];

    if (frame === undefined) {
      throw new Error('a frame closed');
    }

    await fillOneField(frame, assignment, pickValue(values, assignment.role));
  }
}

async function fillOneField(
  frame: Frame,
  assignment: RoleAssignment,
  value: string,
): Promise<void> {
  const mark = 'data-nixie-fill';

  await frame.evaluate(`(() => {
  const el = document.querySelectorAll('input, select, textarea')[${String(assignment.ordinal)}];
  if (el) el.setAttribute('${mark}', '1');
})()`);

  try {
    await frame.locator(`[${mark}="1"]`).fill(value, { timeout: actionTimeoutMs });
  } finally {
    await frame
      .evaluate(
        `document.querySelectorAll('[${mark}]').forEach((el) => el.removeAttribute('${mark}'))`,
      )
      .catch(() => null);
  }
}

function pickValue(fields: FillRequest['fields'], role: FillRole): string {
  const own = fields.find((field) => field.role === role);

  if (own !== undefined) {
    return own.value;
  }

  const other = fields.find((field) => field.role === (role === 'email' ? 'username' : 'email'));

  return other?.value ?? '';
}

interface AfterFill {
  readonly origin: string;
  readonly expectURL: string;
  readonly filled: readonly FillRole[];
}

const textLimitBytes = 3 * 65_536;

async function readAfter(id: string, tab: Tab, after: AfterFill): Promise<ComputerReply> {
  const page = tab.page;

  try {
    await page.waitForLoadState('load', { timeout: actionTimeoutMs });
  } catch {
    // a page that is still loading is read as it stands
  }

  const isMarked = await page
    .evaluate('window.__nixieFill === 1')
    .then((result) => result === true)
    .catch(() => false);

  const isNavigated = !isMarked || page.url() !== after.expectURL;

  const read = await readTabPage(id, tab, {
    mode: 'snapshot',
    textBytes: textLimitBytes,
    isDiskNew: false,
    landing: null,
  });

  if (read.page.url.startsWith('chrome-error:')) {
    return {
      kind: 'fill-refused',
      ok: false,
      reason: 'failed',
      origin: after.origin,
      report: null,
    };
  }

  const hasPasswordField = await probePasswordField(page);

  const report = isNavigated
    ? null
    : pickFieldRoles({
        url: page.url(),
        topOrigin: toOrigin(page.url()),
        frames: await readFrameFields(page),
        roles: ['username', 'email', 'password'],
        submit: null,
      }).report;

  return {
    kind: 'filled',
    ok: true,
    origin: after.origin,
    page: read.page,
    filled: [...after.filled],
    isNavigated,
    hasPasswordField,
    report,
  };
}

async function probePasswordField(page: Page): Promise<boolean> {
  const frames: readonly FrameFields[] = await readFrameFields(page);

  return frames.some(
    (frame) =>
      frame.frameIndex === 0 &&
      frame.fields.some((field) => field.type?.toLowerCase() === 'password' && field.isVisible),
  );
}
