import type { ComputerReply, ComputerRequest, FillReport, FillRole } from '@heynixie/wire/computer';
import { fillRoles } from '@heynixie/wire/computer';
import type { Frame, Page } from 'playwright-core';
import invariant from 'tiny-invariant';
import { toSelector } from './act-on-tab';
import type { FrameFields, RoleAssignment } from './pick-field-roles';
import { pickFieldRoles } from './pick-field-roles';
import type { SubmitFacts } from './read-frame-fields';
import { readFrameFields, readSubmitFacts, toOrigin } from './read-frame-fields';
import { readTabPage } from './read-tab-page';
import type { Tab } from './types';

type FillRequest = Extract<ComputerRequest, { op: 'fill' }>;

// Set just before the first value is typed, because a fill that throws or times out may have typed
// part of it
interface FillProgress {
  hasFilled: boolean;
}

// Fills the roles a sign-in form holds and presses its submit control, in one action. A refusal
// during the fill fills nothing more and presses nothing, and says whether any field was filled.
// No report, error text or log holds a value.
export async function fillTab(id: string, tab: Tab, request: FillRequest): Promise<ComputerReply> {
  const progress: FillProgress = { hasFilled: false };

  try {
    return await runFill(id, tab, request, progress);
  } catch (error) {
    const name = error instanceof Error ? error.name : 'Error';

    return refuse(
      'failed',
      toOrigin(tab.page.url()),
      { url: tab.page.url(), frames: [], fields: [], error: `the fill threw ${name}` },
      progress.hasFilled,
    );
  }
}

const actionTimeoutMs = 10_000;

async function runFill(
  id: string,
  tab: Tab,
  request: FillRequest,
  progress: FillProgress,
): Promise<ComputerReply> {
  const page = tab.page;
  const selector = toSelector(request.submit.element);

  // Read the fields, then the submit control, then compare the live page with the expected one, so
  // a page that moved while they were read fills nothing. The control is read last so that a page
  // that dropped it during the field reads is seen here, and read again before each fill.
  const frames = await readFrameFields(page);
  const submit = await readSubmitFacts(page, selector);

  const liveURL = page.url();
  const liveOrigin = toOrigin(liveURL);

  if (liveOrigin !== request.expectOrigin) {
    return refuse('origin_mismatch', liveOrigin, null, false);
  }

  if (liveURL !== request.expectURL) {
    return refuse('page_changed', liveOrigin, null, false);
  }

  if (submit === null) {
    return refuse('stale_element', liveOrigin, null, false);
  }

  const picked = pickFieldRoles({
    url: liveURL,
    topOrigin: liveOrigin,
    frames,
    roles: buildFillRoles(request.fields.map((field) => field.role)),
    submit: { formKey: submit.formKey },
  });

  if (submit.formAction !== null && submit.formAction !== liveOrigin) {
    return refuse('cross_origin_submit', liveOrigin, picked.report, false);
  }

  const isNewMissing =
    request.fields.some((field) => field.role === 'new_password') &&
    !picked.assignments.some((assignment) => assignment.role === 'new_password');

  if (picked.isBlocked || picked.assignments.length === 0 || isNewMissing) {
    return refuse('no_field', liveOrigin, picked.report, false);
  }

  const staleReason = await fillAssignments(page, picked.assignments, request.fields, {
    guard: { expectOrigin: request.expectOrigin, expectURL: request.expectURL, selector, submit },
    progress,
  });

  if (staleReason !== null) {
    return refuse(staleReason, liveOrigin, picked.report, progress.hasFilled);
  }

  await page.evaluate('window.__nixieFill = 1');
  await page.locator(selector).click({ timeout: actionTimeoutMs });

  return readAfter(id, tab, {
    origin: liveOrigin,
    expectURL: request.expectURL,
    filled: [...new Set(picked.assignments.map((assignment) => assignment.role))],
  });
}

type FillReply = Extract<ComputerReply, { kind: 'filled' | 'fill-refused' }>;

function refuse(
  reason: Extract<ComputerReply, { kind: 'fill-refused' }>['reason'],
  origin: string | null,
  report: FillReport | null,
  hasFilled: boolean,
): FillReply {
  return { kind: 'fill-refused', ok: false, reason, origin, hasFilled, report };
}

// A site may take its email where the caller named a username, and the other way round
function buildFillRoles(roles: readonly FillRole[]): readonly FillRole[] {
  const set = new Set(roles);

  if (set.has('username') || set.has('email')) {
    set.add('username');
    set.add('email');
  }

  return [...set];
}

const fillMark = 'data-nixie-fill';

type StaleReason = 'origin_mismatch' | 'page_changed' | 'stale_element';

interface FillGuard {
  readonly expectOrigin: string;
  readonly expectURL: string;
  readonly selector: string;
  readonly submit: SubmitFacts;
}

interface FillChecks {
  readonly guard: FillGuard;
  readonly progress: FillProgress;
}

// Marks every control first, so a control that changed since the read fills nothing. Then checks
// the page, the submit control and the control's frame right before each fill, and once more before
// the submit, because the page can change in reply to a fill.
async function fillAssignments(
  page: Page,
  assignments: readonly RoleAssignment[],
  values: FillRequest['fields'],
  checks: FillChecks,
): Promise<StaleReason | null> {
  const frames = page.frames();

  const touched = new Set<Frame>();

  try {
    for (const [index, assignment] of assignments.entries()) {
      const frame = frames[assignment.frameIndex];

      if (frame === undefined) {
        throw new Error('a frame closed');
      }

      touched.add(frame);

      const isSame: unknown = await frame.evaluate(
        buildMarkScript(assignment, index, checks.guard.expectOrigin),
      );

      if (isSame !== true) {
        throw new Error('a control changed');
      }
    }

    for (const [index, assignment] of assignments.entries()) {
      const frame = frames[assignment.frameIndex];

      invariant(frame !== undefined, 'the frame was marked a moment ago');

      const refusal = await readStaleReason(page, checks.guard, { frame, index });

      if (refusal !== null) {
        return refusal;
      }

      checks.progress.hasFilled = true;

      await frame
        .locator(`[${fillMark}="${String(index)}"]`)
        .fill(pickValue(values, assignment.role), { timeout: actionTimeoutMs });
    }

    return await readStaleReason(page, checks.guard, null);
  } finally {
    await Promise.all(
      [...touched].map((frame) =>
        frame
          .evaluate(
            `document.querySelectorAll('[${fillMark}]').forEach((el) => el.removeAttribute('${fillMark}'))`,
          )
          .catch(() => null),
      ),
    );
  }
}

function buildMarkScript(assignment: RoleAssignment, index: number, origin: string): string {
  return `(() => {
  if (location.origin !== ${JSON.stringify(origin)}) return false;
  const el = document.querySelectorAll('input, select, textarea')[${String(assignment.ordinal)}];
  const same = (value, expected) => (value === null || value === undefined ? null : String(value).trim().replace(/\\s+/g, ' ').slice(0, 80)) === expected;
  if (!el || el.tagName.toLowerCase() !== ${JSON.stringify(assignment.tag)}) return false;
  if (el.tagName === 'INPUT' && !same(el.getAttribute('type') || 'text', ${JSON.stringify(assignment.type)})) return false;
  if (!same(el.getAttribute('name'), ${JSON.stringify(assignment.name)})) return false;
  if (!same(el.getAttribute('id'), ${JSON.stringify(assignment.id)})) return false;
  el.setAttribute('${fillMark}', '${String(index)}');
  return true;
})()`;
}

interface MarkedControl {
  readonly frame: Frame;
  readonly index: number;
}

async function readStaleReason(
  page: Page,
  guard: FillGuard,
  control: MarkedControl | null,
): Promise<StaleReason | null> {
  // a frame that navigated or closed during a check throws, and holds neither control
  const submit = await readSubmitFacts(page, guard.selector).catch(() => null);

  const controlState: unknown =
    control === null
      ? 'present'
      : await control.frame
          .evaluate(buildControlStateScript(control.index, guard.expectOrigin))
          .catch(() => 'gone');

  const liveURL = page.url();

  if (toOrigin(liveURL) !== guard.expectOrigin || controlState === 'other_origin') {
    return 'origin_mismatch';
  }

  if (liveURL !== guard.expectURL) {
    return 'page_changed';
  }

  const isSameSubmit =
    submit?.formKey === guard.submit.formKey && submit.formAction === guard.submit.formAction;

  return isSameSubmit && controlState === 'present' ? null : 'stale_element';
}

function buildControlStateScript(index: number, origin: string): string {
  return `(() => {
  if (location.origin !== ${JSON.stringify(origin)}) return 'other_origin';
  return document.querySelector('[${fillMark}="${String(index)}"]') ? 'present' : 'gone';
})()`;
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
    return refuse('failed', after.origin, null, true);
  }

  const hasPasswordField = await probePasswordField(page);

  const report = isNavigated
    ? null
    : pickFieldRoles({
        url: page.url(),
        topOrigin: toOrigin(page.url()),
        frames: await readFrameFields(page),
        roles: fillRoles,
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

  const topOrigin = toOrigin(page.url());

  return frames.some(
    (frame) =>
      frame.origin === topOrigin &&
      frame.fields.some((field) => field.type?.toLowerCase() === 'password' && field.isVisible),
  );
}
