import type { GuestAsk } from '@heynixie/computer-wire';
import type { Clock } from '@zgeoff/std';
import { toSettledResult } from '@zgeoff/std';
import type { Frame } from 'playwright-core';
import { awaitSettledPage } from '../browser/await-settled-page.ts';
import type { TabReply } from '../browser/build-stop.ts';
import { buildStop } from '../browser/build-stop.ts';
import { clearCardFields } from '../browser/clear-card-fields.ts';
import { ACTION_LIMIT_MS } from '../browser/constants.ts';
import { probeCardHeld } from '../browser/probe-card-held.ts';
import { readControl } from '../browser/read-control.ts';
import type { RunAct } from '../browser/settle-by-abort.ts';
import { settleByAbort } from '../browser/settle-by-abort.ts';
import type { Tab } from '../browser/types.ts';
import type { AskContext, FillNews, TypedValue } from '../daemon/types.ts';
import { readPage } from '../page/read-page.ts';
import { toOrigin } from '../page/to-origin.ts';
import type { GuardedControl } from './read-guarded-control.ts';
import { readGuardedControl } from './read-guarded-control.ts';
import { runGuardedClick } from './run-guarded-click.ts';
import { watchCard } from './watch-card.ts';
import { watchLeaving } from './watch-leaving.ts';
import { writeSecret } from './write-secret.ts';

export type FillAsk = Extract<GuestAsk, { kind: 'type-secrets' }>;

export interface FillOptions extends AskContext {
  readonly sendNews: (news: FillNews) => void;
  readonly clock: Clock;
}

// Types a password or a card, with the values that go beside it, and presses the submit once. All is
// checked before nixie opens a value, and again before each key and as the press lands. A card that
// was typed and not sent is taken off the page again.
export function typeSecrets(tab: Tab, ask: FillAsk, options: FillOptions): Promise<TabReply> {
  return settleByAbort(
    (runAct) => answerFill(tab, ask, { ...options, runAct }),
    options.signal,
    buildStop('failed', { mayHaveActed: true }),
  );
}

type FillStop = Extract<TabReply, { kind: 'typed-secrets' }>['stoppedAt'];

const QUIET_LIMIT_MS = 3000;

interface FillWork extends FillOptions {
  readonly runAct: RunAct;
}

async function answerFill(tab: Tab, ask: FillAsk, options: FillWork): Promise<TabReply> {
  const progress = { hasFilled: false, hasTypedCard: false, hasPressed: false };
  const filled = toOrigin(tab.page.url());

  tab.gate.takeRefusal(tab.frameID);

  const ran = await toSettledResult(runFill(tab, ask, { ...options, progress }));

  // a step that failed left the page in another state than the one that was checked
  const stoppedAt: FillStop = ran.status === 'fulfilled' ? ran.value : { kind: 'changed' };

  // a fill that typed nothing can still stand on a page that holds an earlier one's card
  await options.runAct(() => removeCard(tab, progress));

  if (progress.hasTypedCard) {
    watchCard(tab, { ...options, page: ask.page });
  }

  if (progress.hasPressed) {
    await awaitSettledPage(tab, QUIET_LIMIT_MS);
  }

  const refusal = tab.gate.takeRefusal(tab.frameID);

  if (refusal !== null) {
    return buildStop(refusal, { mayHaveActed: true });
  }

  const text = await toSettledResult(readOwnWords(tab, filled));

  return {
    kind: 'typed-secrets',
    stoppedAt,
    hasFilled: progress.hasFilled,
    text: text.status === 'fulfilled' ? text.value : null,
  };
}

interface FillProgress {
  hasFilled: boolean;
  hasTypedCard: boolean;
  hasPressed: boolean;
}

interface FillRun extends FillWork {
  readonly progress: FillProgress;
}

// Null once the submit was pressed.
async function runFill(tab: Tab, ask: FillAsk, run: FillRun): Promise<FillStop> {
  const documents = ask.page;

  if (tab.documents !== documents) {
    return { kind: 'changed' };
  }

  const planned = await readPlan(tab, ask);

  if (planned.kind === 'stopped') {
    return planned.at;
  }

  const plan = planned.plan;
  const refusal = pickPlanRefusal(plan, toOrigin(tab.page.url()));

  if (refusal !== null) {
    return refusal;
  }

  const opened = await run.openFill({
    origin: toOrigin(tab.page.url()),
    controls: plan.secrets.map((one) => ({
      control: one.control,
      origin: one.origin,
      depth: measureDepth(one.frame),
    })),
  });

  const values = opened === null ? null : pairValues(plan, ask, opened);

  if (values === null) {
    return { kind: 'site' };
  }

  const isOver = (): boolean => run.signal.aborted || tab.documents !== documents;

  const check = async (withTexts: boolean): Promise<FillStop> => {
    const change = isOver() ? null : await readChange(plan, withTexts);

    return isOver() ? { kind: 'changed' } : change;
  };

  const before = await check(true);

  if (before !== null) {
    return before;
  }

  // The typing, the press and the removal of the card are one act, because an ask that was given up
  // between them would leave the card on the page.
  const typed = await run.runAct(async () => {
    try {
      return await typeValues(tab, { plan, values, check }, run);
    } finally {
      await removeCard(tab, run.progress);
    }
  });

  return typed === 'given-up' ? { kind: 'changed' } : typed;
}

interface FillPlan {
  readonly plain: readonly GuardedControl[];
  readonly secrets: readonly GuardedControl[];
  readonly expected: readonly GuardedControl[];
  readonly submit: GuardedControl;
}

type PlanReading =
  | { readonly kind: 'found'; readonly plan: FillPlan }
  | { readonly kind: 'stopped'; readonly at: FillStop };

async function readPlan(tab: Tab, ask: FillAsk): Promise<PlanReading> {
  const read = async (control: string): Promise<GuardedControl | null> => {
    const placed = await readControl(tab, control);

    return placed === null
      ? null
      : readGuardedControl({ control, frame: placed.frame, element: placed.element });
  };

  const plain = await readEach(
    ask.values.map((value) => value.control),
    read,
  );

  const secrets = await readEach(ask.fields, read);

  const missing = plain.missing ?? secrets.missing;

  if (missing !== null) {
    return { kind: 'stopped', at: { kind: 'control', control: missing } };
  }

  const expected = await readEach(
    ask.expect.map((one) => one.control),
    read,
  );

  const unexpected =
    expected.missing ??
    ask.expect.find((one, index) => expected.found[index]?.text !== toPlainText(one.text))?.control;

  if (unexpected !== undefined) {
    return { kind: 'stopped', at: { kind: 'expect', control: unexpected } };
  }

  const submit = await read(ask.submit);

  return submit === null
    ? { kind: 'stopped', at: { kind: 'submit', control: ask.submit } }
    : {
        kind: 'found',
        plan: { plain: plain.found, secrets: secrets.found, expected: expected.found, submit },
      };
}

interface EachReading {
  readonly found: readonly GuardedControl[];
  readonly missing: string | null;
}

async function readEach(
  controls: readonly string[],
  read: (control: string) => Promise<GuardedControl | null>,
): Promise<EachReading> {
  const found = await Promise.all(controls.map((control) => read(control)));

  const missing = controls.find((_control, index) => found[index] === null);

  return { found: found.filter((one) => one !== null), missing: missing ?? null };
}

function toPlainText(text: string): string {
  return text.trim().replaceAll(/\s+/gu, ' ');
}

const CARD_FIELD = /(?:^|\s)cc-/u;

// Why a fill may not start, from where its controls sit and send. A password goes to the page's own
// origin alone, and a card to that or to the payment frame that holds its field, which nixie judges.
function pickPlanRefusal(plan: FillPlan, topOrigin: string): FillStop {
  const cards = plan.secrets.filter((one) => CARD_FIELD.test(one.facts.autocomplete));

  const origins = new Set([topOrigin, ...cards.map((one) => one.origin)]);

  const stray = plan.plain.find((one) => !origins.has(one.origin));

  if (stray !== undefined) {
    return { kind: 'control', control: stray.control };
  }

  const isFieldLeaving = [...plan.plain, ...plan.secrets].some(
    (one) =>
      one.facts.postsTo !== null &&
      one.facts.postsTo !== topOrigin &&
      !(one.facts.postsTo === one.origin && origins.has(one.origin)),
  );

  const submitsTo = plan.submit.facts.postsTo;
  const isLeaving = isFieldLeaving || (submitsTo !== null && !origins.has(submitsTo));

  return isLeaving ? { kind: 'submit', control: plan.submit.control } : null;
}

// 0 in the page, and 1 in a frame directly in it
function measureDepth(frame: Frame): number {
  const parent = frame.parentFrame();

  return parent === null ? 0 : measureDepth(parent) + 1;
}

interface PlannedValue {
  readonly guarded: GuardedControl;
  readonly value: string;
  readonly isSecret: boolean;
}

// Each control with what goes into it, or null when nixie opened no value for one of them.
function pairValues(
  plan: FillPlan,
  ask: FillAsk,
  opened: readonly TypedValue[],
): readonly PlannedValue[] | null {
  const plain = plan.plain.map((guarded, index) => ({
    guarded,
    value: ask.values[index]?.value ?? '',
    isSecret: false,
  }));

  const secrets = plan.secrets.flatMap((guarded) => {
    const own = opened.find((one) => one.control === guarded.control);

    return own === undefined ? [] : [{ guarded, value: own.value, isSecret: true }];
  });

  return secrets.length === plan.secrets.length ? [...plain, ...secrets] : null;
}

// What about the fill's controls is no longer as it was found, or null.
async function readChange(plan: FillPlan, withTexts: boolean): Promise<FillStop> {
  for (const guarded of [...plan.plain, ...plan.secrets, plan.submit]) {
    const now = await readGuardedControl(guarded);

    if (now?.identity !== guarded.identity) {
      return { kind: 'changed', control: guarded.control };
    }
  }

  for (const guarded of withTexts ? plan.expected : []) {
    const now = await readGuardedControl(guarded);

    if (now?.text !== guarded.text) {
      return { kind: 'expect', control: guarded.control };
    }
  }

  return null;
}

interface CheckedFill {
  readonly plan: FillPlan;
  readonly values: readonly PlannedValue[];

  // What is no longer as it was found, or null. The texts of the page count only when asked for.
  readonly check: (withTexts: boolean) => Promise<FillStop>;
}

const CARD_PART = /(?:^|\s)cc-(?:number|exp|csc)/u;

// Null once the submit was pressed.
async function typeValues(tab: Tab, fill: CheckedFill, run: FillRun): Promise<FillStop> {
  const plan = fill.plan;

  for (const typed of fill.values) {
    const change = await fill.check(false);

    if (change !== null) {
      return change;
    }

    const isCard = CARD_PART.test(typed.guarded.facts.autocomplete);

    if (typed.isSecret) {
      // from here the value may be on the page, even when the write fails
      tab.holdsCard ||= isCard;

      watchLeaving(tab, run);

      run.progress.hasTypedCard ||= isCard;
    }

    const hadFilled = run.progress.hasFilled;

    run.progress.hasFilled = true;

    const isWritten = await writeSecret(typed.guarded, typed.value, typed.isSecret);

    if (!isWritten) {
      run.progress.hasFilled = hadFilled;

      return { kind: 'changed', control: typed.guarded.control };
    }
  }

  // a checkout counts its total again after the card is typed
  await plan.submit.element.waitForElementState('enabled', { timeout: ACTION_LIMIT_MS });

  await awaitSettledPage(tab, QUIET_LIMIT_MS);

  const after = await fill.check(true);

  if (after !== null) {
    return after;
  }

  run.progress.hasPressed = true;

  const outcome = await runGuardedClick({ submit: plan.submit, expected: plan.expected });

  if (outcome === 'clicked') {
    return null;
  }

  run.progress.hasPressed = false;

  const cause = await readChange(plan, true);

  return cause ?? { kind: 'submit' };
}

// Takes a card that was typed and not sent off the page.
async function removeCard(tab: Tab, progress: FillProgress): Promise<void> {
  if (!progress.hasPressed && tab.holdsCard) {
    await clearCardFields(tab);
    await probeCardHeld(tab);
  }
}

// The words of the page that the site of the fill wrote itself, or null once the tab is on another
// site. A rule may deny any other site, and nixie judges none for the reply of a fill.
async function readOwnWords(tab: Tab, origin: string): Promise<string | null> {
  const first = await readPage(tab, { withPicture: false });

  const withheld = first?.frames.filter((frame) => frame !== origin) ?? [];

  const page =
    withheld.length === 0 ? first : await readPage(tab, { withPicture: false, withheld });

  const isOwn =
    page !== null &&
    toOrigin(page.address) === origin &&
    page.frames.every((frame) => frame === origin || withheld.includes(frame));

  return isOwn ? page.text : null;
}
