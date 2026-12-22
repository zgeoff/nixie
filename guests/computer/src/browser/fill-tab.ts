import type {
  AskCardFramesPicked,
  ComputerReply,
  ComputerRequest,
  FillRole,
  FillStage,
} from '@heynixie/wire/computer';
import { cardFillRoles } from '@heynixie/wire/computer';
import type { Frame, JSHandle, Page } from 'playwright-core';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { toSelector } from './act-on-tab';
import { awaitBankCheck } from './await-bank-check';
import type { BankCheckTimes } from './await-bank-check';
import { awaitQuietPage } from './await-quiet-page';
import { clearCardFields } from './clear-card-fields';
import { pickCardRoles, toCardToken } from './pick-card-roles';
import type { FrameFields, RoleAssignment, RolePick } from './pick-field-roles';
import { pickFieldRoles } from './pick-field-roles';
import { probeCardHeld } from './probe-card-held';
import { readAfter } from './read-after';
import type { SubmitFacts } from './read-frame-fields';
import { readFrameFields, readSubmitFacts, toOrigin } from './read-frame-fields';
import { readPageTotal } from './read-page-total';
import { refuseFill, stoppedInChecks } from './refuse-fill';
import { runSubmitClick } from './run-submit-click';
import type { BrowserScanResult, FillProgress, Tab } from './types';

type FillRequest = Extract<ComputerRequest, { op: 'fill' }>;

export interface FillOptions {
  readonly bankCheck: BankCheckTimes;

  // tells the server which frames hold the picked card fields, once per card fill, and rejects when
  // the server cancels the fill
  readonly askCardFramesPicked: AskCardFramesPicked;
}

// Fills the roles a form holds and presses its submit control, in one action. A refusal fills
// nothing more and presses nothing, and says whether any field was filled. A card fill that ends
// before its click clears its fields. No report, error text or log holds a value.
export async function fillTab(
  id: string,
  tab: Tab,
  request: FillRequest,
  options: FillOptions,
): Promise<ComputerReply> {
  const progress: FillProgress = { hasFilled: false, hasClicked: false };
  const isCard = request.fields.some((field) => isCardRole(field.role));

  const scans = new Set<Promise<BrowserScanResult>>();

  tab.fillScans = scans;

  const result = await runFillSafely(id, tab, request, { progress, options, isCard });

  tab.fillScans = null;

  // The page can remove its fields before the server answers a scan of the submission.
  const verdicts = result.kind === 'filled' ? await Promise.all(scans) : [];

  const reply =
    result.kind === 'filled' && verdicts.some((reason) => reason !== null)
      ? refuseFill('failed', result.origin, null, { hasFilled: true, stoppedAt: 'after_click' })
      : result;

  if (isCard && reply.kind === 'fill-refused' && progress.hasFilled) {
    await clearCardFields(tab);
    await probeCardHeld(tab);
  }

  return reply;
}

function isCardRole(role: FillRole): boolean {
  return cardFillRoles.some((card) => card === role);
}

interface FillRun {
  readonly progress: FillProgress;
  readonly options: FillOptions;
  readonly isCard: boolean;
}

async function runFillSafely(
  id: string,
  tab: Tab,
  request: FillRequest,
  run: FillRun,
): Promise<ComputerReply> {
  try {
    return await runFill(id, tab, request, run);
  } catch (error) {
    const name = error instanceof Error ? error.name : 'Error';
    const report = { url: tab.page.url(), frames: [], fields: [], error: `the fill threw ${name}` };

    // a card fill that threw before the click submitted nothing, so it ends as a refusal that
    // clears the card and credits the charge, with the report for the failure record
    const reason = run.isCard && !run.progress.hasClicked ? 'stale_element' : 'failed';

    return refuseFill(reason, toOrigin(tab.page.url()), report, {
      hasFilled: run.progress.hasFilled,
      stoppedAt: pickThrownStage(run.progress),
    });
  }
}

const actionTimeoutMs = 10_000;

interface FillGuard {
  readonly expectOrigin: string;

  // the origins a control's frame may have: the page's own, and for a card its payment frames
  readonly allowedOrigins: readonly string[];
  readonly expectURL: string;
  readonly selector: string;
  readonly submit: SubmitFacts;
}

async function runFill(
  id: string,
  tab: Tab,
  request: FillRequest,
  run: FillRun,
): Promise<ComputerReply> {
  const page = tab.page;
  const progress = run.progress;
  const selector = toSelector(request.submit.element);

  // Read the fields, then the submit control, then compare the live page with the expected one, so
  // a page that moved while they were read fills nothing. The control is read last so that a page
  // that dropped it during the field reads is seen here, and read again before each fill.
  const frames = await readFrameFields(page);
  const submit = await readSubmitFacts(page, selector);

  const liveURL = page.url();
  const liveOrigin = toOrigin(liveURL);

  if (liveOrigin !== request.expectOrigin) {
    return refuseFill('origin_mismatch', liveOrigin, null, stoppedInChecks);
  }

  if (liveURL !== request.expectURL) {
    return refuseFill('page_changed', liveOrigin, null, stoppedInChecks);
  }

  if (submit === null) {
    return refuseFill('stale_element', liveOrigin, null, stoppedInChecks);
  }

  const picked = pickRoles(request, { frames, liveURL, liveOrigin, submit, isCard: run.isCard });
  const pickedOrigins = picked.origins;
  const allowedOrigins = run.isCard ? [liveOrigin, ...pickedOrigins] : [liveOrigin];

  if (picked.refusal === 'cross_origin_submit') {
    return refuseFill('cross_origin_submit', liveOrigin, picked.report, stoppedInChecks);
  }

  if (submit.formAction !== null && !allowedOrigins.includes(submit.formAction)) {
    return refuseFill('cross_origin_submit', liveOrigin, picked.report, stoppedInChecks);
  }

  const isNewMissing =
    request.fields.some((field) => field.role === 'new_password') &&
    !picked.assignments.some((assignment) => assignment.role === 'new_password');

  if (picked.isBlocked || picked.assignments.length === 0 || isNewMissing) {
    return refuseFill('no_field', liveOrigin, picked.report, stoppedInChecks);
  }

  // a card fill checks the total even when the call found none, so a total that appears by now
  // cancels the click
  if (run.isCard || request.submit.expectTotal !== null) {
    const total = await readPageTotal(tab);

    if (total !== request.submit.expectTotal) {
      return refuseFill('total_changed', liveOrigin, picked.report, stoppedInChecks);
    }
  }

  if (run.isCard) {
    try {
      await run.options.askCardFramesPicked(id, allowedOrigins);
    } catch {
      return refuseFill('failed', liveOrigin, picked.report, stoppedInChecks);
    }
  }

  const guard: FillGuard = {
    expectOrigin: request.expectOrigin,
    allowedOrigins,
    expectURL: request.expectURL,
    selector,
    submit,
  };

  const staleReason = await fillAssignments(page, picked.assignments, request.fields, {
    guard,
    progress,
    onFilling: () => {
      tab.holdsCard ||= run.isCard;
    },
  });

  if (staleReason !== null) {
    return refuseFill(staleReason, liveOrigin, picked.report, {
      hasFilled: progress.hasFilled,
      stoppedAt: 'typing',
    });
  }

  // a checkout recalculates after the card is typed, so a card fill waits for the page to go quiet
  // and checks the page again before it arms the click
  const settledReason = run.isCard ? await readSettledReason(tab, guard) : null;

  if (settledReason !== null) {
    return refuseFill(settledReason, liveOrigin, picked.report, {
      hasFilled: progress.hasFilled,
      stoppedAt: 'typing',
    });
  }

  const clicked = await runSubmitClick(tab, {
    selector,
    expectTotal: request.submit.expectTotal,
    isCard: run.isCard,
    progress,
    timeoutMs: actionTimeoutMs,
  });

  if (clicked.kind === 'refused') {
    return refuseFill(clicked.reason, liveOrigin, picked.report, {
      hasFilled: progress.hasFilled,
      stoppedAt: clicked.isPressed ? 'click' : 'typing',
    });
  }

  const pageTotal = clicked.pageTotal;

  const bankCheck = run.isCard
    ? await awaitBankCheck(page, allowedOrigins, run.options.bankCheck)
    : 'none';

  return readAfter(id, tab, {
    origin: liveOrigin,
    expectURL: request.expectURL,
    filled: [...new Set(picked.assignments.map((assignment) => assignment.role))],
    pageTotal,
    bankCheck,
  });
}

interface PickedFields extends RolePick {
  // the refusal a card fill makes before it types, or null; a fill of another kind has none
  readonly refusal: 'no_field' | 'cross_origin_submit' | null;

  // the origin of each frame that holds a picked card field; empty for another kind of fill
  readonly origins: readonly string[];
}

interface PickFacts {
  readonly frames: readonly FrameFields[];
  readonly liveURL: string;
  readonly liveOrigin: string;
  readonly submit: SubmitFacts;
  readonly isCard: boolean;
}

function pickRoles(request: FillRequest, facts: PickFacts): PickedFields {
  if (facts.isCard) {
    return pickCardRoles({
      url: facts.liveURL,
      topOrigin: facts.liveOrigin,
      frames: facts.frames,
    });
  }

  const picked = pickFieldRoles({
    url: facts.liveURL,
    topOrigin: facts.liveOrigin,
    frames: facts.frames,
    roles: buildFillRoles(request.fields.map((field) => field.role)),
    submit: { formKey: facts.submit.formKey },
  });

  return { ...picked, refusal: null, origins: [] };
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

interface FillChecks {
  readonly guard: FillGuard;
  readonly progress: FillProgress;

  // runs right before the first value is typed
  readonly onFilling: () => void;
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
        buildMarkScript(assignment, index, checks.guard.allowedOrigins),
      );

      if (isSame !== true) {
        throw new Error('a control changed');
      }
    }

    for (const [index, assignment] of assignments.entries()) {
      const frame = frames[assignment.frameIndex];

      invariant(frame !== undefined, 'the frame was marked a moment ago');

      const cardToken = toCardToken(assignment.role);

      const refusal = await readStaleReason(page, checks.guard, { frame, index, cardToken });

      if (refusal !== null) {
        return refusal;
      }

      checks.onFilling();

      const value = pickValue(values, assignment.role);

      if (cardToken === null) {
        checks.progress.hasFilled = true;

        await frame
          .locator(`[${fillMark}="${String(index)}"]`)
          .fill(value, { timeout: actionTimeoutMs });

        continue;
      }

      const written = await writeCardPart(frame, { assignment, index, cardToken, value }, checks);

      if (written !== null) {
        return written;
      }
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

function buildMarkScript(
  assignment: RoleAssignment,
  index: number,
  allowedOrigins: readonly string[],
): string {
  return `(() => {
  if (!${JSON.stringify(allowedOrigins)}.includes(location.origin)) return false;
  const el = document.querySelectorAll('input, select, textarea')[${String(assignment.ordinal)}];
  const same = (value, expected) => (value === null || value === undefined ? null : String(value).trim().replace(/\\s+/g, ' ').slice(0, 80)) === expected;
  if (!el || el.tagName.toLowerCase() !== ${JSON.stringify(assignment.tag)}) return false;
  if (el.tagName === 'INPUT' && !same(el.getAttribute('type') || 'text', ${JSON.stringify(assignment.type)})) return false;
  if (!same(el.getAttribute('name'), ${JSON.stringify(assignment.name)})) return false;
  if (!same(el.getAttribute('id'), ${JSON.stringify(assignment.id)})) return false;
  if (!${buildTokenTest(toCardToken(assignment.role))}) return false;
  el.setAttribute('${fillMark}', '${String(index)}');
  return true;
})()`;
}

// A script expression that is true while the control `el` still names the card part, so a page
// that changes a field's `autocomplete` mid-checkout gets no card value.
function buildTokenTest(cardToken: string | null): string {
  return cardToken === null
    ? 'true'
    : `(el.getAttribute('autocomplete') || '').toLowerCase().split(/\\s+/).includes(${JSON.stringify(cardToken)})`;
}

interface MarkedControl {
  readonly frame: Frame;
  readonly index: number;

  // the `autocomplete` token the control must still carry; null for a field that is no card part
  readonly cardToken: string | null;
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
          .evaluate(buildControlStateScript(control.index, guard.allowedOrigins, control.cardToken))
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

function buildControlStateScript(
  index: number,
  allowedOrigins: readonly string[],
  cardToken: string | null,
): string {
  return `(() => {
  if (!${JSON.stringify(allowedOrigins)}.includes(location.origin)) return 'other_origin';
  const el = document.querySelector('[${fillMark}="${String(index)}"]');
  if (!el) return 'gone';
  return ${buildTokenTest(cardToken)} ? 'present' : 'gone';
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

interface CardPart {
  readonly assignment: RoleAssignment;
  readonly index: number;
  readonly cardToken: string;
  readonly value: string;
}

// Waits for the field to take a value, then checks and writes it in one script, so a field that
// stopped naming its card part, or moved to another origin, in the wait gets nothing
async function writeCardPart(
  frame: Frame,
  part: CardPart,
  checks: FillChecks,
): Promise<StaleReason | null> {
  await frame.waitForFunction(buildEditableScript(part.index), undefined, {
    timeout: actionTimeoutMs,
  });

  // a string script runs as an expression and takes no argument, so the script makes a function, and
  // the value goes to it as an argument, never inside the script's text
  const write = await frame.evaluateHandle<(value: string) => unknown, undefined>(
    buildWriteScript(part, checks.guard.allowedOrigins),
    undefined,
  );

  const hadFilled = checks.progress.hasFilled;

  // a value can land even when the call throws, so the fill counts as filled from here
  checks.progress.hasFilled = true;

  const written = await runWrite(write, part.value);

  // the script gives any other answer before it sets the value, so this part typed nothing
  if (written !== 'written') {
    checks.progress.hasFilled = hadFilled;
  }

  return match(written)
    .with('written', () => null)
    .with('other_origin', () => 'origin_mismatch' as const)
    .otherwise(() => 'stale_element' as const);
}

// true once the marked field takes a value, or is gone, which the write then reports
function buildEditableScript(index: number): string {
  return `(() => {
  const el = document.querySelector('[${fillMark}="${String(index)}"]');
  return !el || (!el.disabled && !el.readOnly);
})()`;
}

// A function the frame calls with the value. It writes the value through the field's own setter and
// sends the events typing sends, only while the field is marked, editable and names its card part.
// A field whose type changed gets nothing. Every answer but `written` comes before the setter runs.
function buildWriteScript(part: CardPart, allowedOrigins: readonly string[]): string {
  return `(value) => {
  if (!${JSON.stringify(allowedOrigins)}.includes(location.origin)) return 'other_origin';
  const el = document.querySelector('[${fillMark}="${String(part.index)}"]');
  if (!el || el.disabled || el.readOnly || !${buildTokenTest(part.cardToken)}) return 'gone';
  const type = String(el.getAttribute('type') || 'text').trim().replace(/\\s+/g, ' ').slice(0, 80);
  if (el.tagName === 'INPUT' && type !== ${JSON.stringify(part.assignment.type)}) return 'type_changed';
  const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype
    : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  el.focus();
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
  el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return 'written';
}`;
}

async function runWrite(
  write: JSHandle<(value: string) => unknown>,
  value: string,
): Promise<unknown> {
  try {
    return await write.evaluate((writeValue, argument) => writeValue(argument), value);
  } finally {
    await write.dispose();
  }
}

// Waits for the submit control to show and enable and for the page to go quiet, then checks the
// page, the control and its form again, so a page that changed in the wait gets no click. A trial
// click would send the page a real click event, so the wait reads the control instead.
async function readSettledReason(tab: Tab, guard: FillGuard): Promise<StaleReason | null> {
  await tab.page.waitForFunction(buildEnabledScript(guard.selector), undefined, {
    timeout: actionTimeoutMs,
  });

  await awaitQuietPage(tab);

  return readStaleReason(tab.page, guard, null);
}

function buildEnabledScript(selector: string): string {
  return `(() => {
  const el = document.querySelector(${JSON.stringify(selector)});
  return !!el && !el.disabled && el.getClientRects().length > 0;
})()`;
}

// A throw once the press began counts as after the click, because the press may have gone out
function pickThrownStage(progress: FillProgress): FillStage {
  if (progress.hasClicked) {
    return 'after_click';
  }

  return progress.hasFilled ? 'typing' : 'checks';
}
