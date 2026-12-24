import type { ActionID } from '@heynixie/kernel';
import { isTyped } from '../binding/is-typed.ts';
import { toCleanError } from '../fetch/to-clean-error.ts';
import { scrubText } from '../scrub/scrub-text.ts';
import type { ValueForm } from '../scrub/types.ts';
import { SecretRefusedError } from '../secret-refused-error.ts';
import { findCardPart } from '../service/find-card-part.ts';
import type { CardPart, SecretScrub } from '../types.ts';
import type { PageHold, TypedValues } from './create-typed-values.ts';
import { pickFillPlace } from './pick-fill-place.ts';
import type { FillOpening, FillPage, FillReport, FoundPage, HeldFill, SecretUse } from './types.ts';

// Opens the locked secrets of these refs with the key that the action's tap brought, which then opens
// nothing more. It throws when there is none.
export type OpenLocked = (
  actionID: ActionID,
  refs: readonly string[],
) => Promise<ReadonlyMap<string, string>>;

export interface PageFillPlan {
  readonly typed: TypedValues;
  readonly scrub: SecretScrub;
  readonly openLocked: OpenLocked;
}

interface FailedOpening {
  readonly kind: 'failed';
  readonly error: unknown;
}

interface OpenedPage {
  readonly page: FoundPage;
  readonly hold: PageHold;
  readonly forms: readonly ValueForm[];
}

interface FillState {
  // what open refused or threw, which stands whatever the browser then says
  end: { readonly kind: 'stopped'; readonly report: FillReport } | FailedOpening | null;
  opened: OpenedPage | null;
  hasAsked: boolean;
}

// Types secrets into the page that a tab shows. The browser says where each control sits, and gets
// the values only once every one of them may go there.
export async function runPageFill(
  plan: PageFillPlan,
  fill: HeldFill,
  signal: AbortSignal,
  fillPage: FillPage,
): Promise<FillReport> {
  const state: FillState = { end: null, opened: null, hasAsked: false };

  const open = async (page: FoundPage): Promise<FillOpening> => {
    if (state.hasAsked) {
      throw new SecretRefusedError('a fill opens its secrets once');
    }

    state.hasAsked = true;

    try {
      const opening = await openFields(plan, fill, page, signal);

      if (opening.kind === 'stopped') {
        const report = { kind: 'stopped', hasFilled: false, at: opening.at, page: null } as const;

        state.end = { kind: 'stopped', report };

        return opening;
      }

      state.opened = opening.opened;

      return { kind: 'opened', values: opening.values };
    } catch (error) {
      state.end = { kind: 'failed', error };
      throw error;
    }
  };

  const reported = await readReport(state, () =>
    fillPage({
      tab: fill.tab,
      values: fill.values,
      fields: fill.fields.map((field) => field.control),
      expect: fill.expect,
      submit: fill.submit,
      signal,
      open,
    }),
  );

  // Nothing opens a secret for a fill that is over.
  state.hasAsked = true;

  return reported;
}

type FieldsOpening =
  | Extract<FillOpening, { kind: 'stopped' }>
  | (Extract<FillOpening, { kind: 'opened' }> & { readonly opened: OpenedPage });

interface PlacedField {
  readonly control: string;
  readonly use: SecretUse;
  readonly origins: readonly string[];
}

async function openFields(
  plan: PageFillPlan,
  fill: HeldFill,
  page: FoundPage,
  signal: AbortSignal,
): Promise<FieldsOpening> {
  const placed: PlacedField[] = [];

  if (URL.parse(page.origin)?.protocol !== 'https:') {
    return { kind: 'stopped', at: { kind: 'site' } };
  }

  for (const field of fill.fields) {
    const use = await field.held.readUse();

    if (use.grant !== undefined || !isTyped(use.sites)) {
      throw new SecretRefusedError('this secret is never typed into a page');
    }

    const place = pickFillPlace(
      { control: field.control, sites: use.sites },
      page,
      fill.attempt.destinations,
    );

    if (place.kind === 'stopped') {
      return place;
    }

    placed.push({ control: field.control, use, origins: place.origins });
  }

  const values = await readValues(plan, fill.attempt.actionID, placed, signal);

  // The last moment before the values leave this process.
  signal.throwIfAborted();

  const hold = plan.typed.hold(values.map((entry) => ({ ...entry, tab: fill.tab })));
  const forms = values.flatMap((entry) => plan.scrub.buildForms(entry.value, entry.cardPart));

  return {
    kind: 'opened',
    values: values.map((entry) => ({ control: entry.control, value: entry.value })),
    opened: { page, hold, forms },
  };
}

interface OpenedValue {
  readonly control: string;
  readonly cardPart: CardPart | undefined;
  readonly value: string;
  readonly origins: readonly string[];
}

async function readValues(
  plan: PageFillPlan,
  actionID: ActionID,
  placed: readonly PlacedField[],
  signal: AbortSignal,
): Promise<readonly OpenedValue[]> {
  const present = new Map<string, string>();

  const locked: string[] = [];

  for (const field of placed) {
    const read = await field.use.source.read(signal);

    if (read.kind === 'locked') {
      locked.push(field.use.ref);
    } else if (read.kind === 'present') {
      present.set(field.use.ref, read.value);
      plan.scrub.add(read.value, { cardPart: findCardPart(field.use.sites) });
    } else {
      throw new SecretRefusedError('there is no secret to type', { why: 'missing' });
    }
  }

  // The scrub's lasting list never gets what a tap opened, which is known while it is on the page.
  const opened = locked.length === 0 ? null : await plan.openLocked(actionID, locked);

  return placed.map((field) => {
    const value = present.get(field.use.ref) ?? opened?.get(field.use.ref);

    if (value === undefined) {
      throw new SecretRefusedError('there is no secret to type', { why: 'missing' });
    }

    return {
      control: field.control,
      cardPart: findCardPart(field.use.sites),
      value,
      origins: field.origins,
    };
  });
}

async function readReport(state: FillState, run: () => Promise<FillReport>): Promise<FillReport> {
  let report: FillReport;

  try {
    report = await run();
  } catch (error) {
    state.hasAsked = true;

    if (state.end?.kind === 'failed') {
      throw state.end.error;
    }

    if (state.opened === null) {
      throw error;
    }

    // Nobody knows what is on the page, so the values stay known until the tab leaves it.
    void releaseWhenGone(state.opened);
    throw toCleanError(error, state.opened.forms);
  }

  if (state.end?.kind === 'failed') {
    throw state.end.error;
  }

  if (state.end !== null) {
    return state.end.report;
  }

  const opened = state.opened;

  if (opened === null) {
    if (report.hasFilled) {
      throw new Error('the browser filled a page that it never described');
    }

    return report;
  }

  // Also when the browser says that it typed nothing, because a value it was given may be there.
  void releaseWhenGone(opened);

  return report.page === null
    ? report
    : { ...report, page: { text: scrubText(report.page.text, opened.forms) } };
}

// A browser that can't say whether the tab left the page leaves the values known.
async function releaseWhenGone(opened: OpenedPage): Promise<void> {
  void endCardWhenGone(opened);

  try {
    await opened.page.left;
  } catch {
    return;
  }

  opened.hold.release();
}

async function endCardWhenGone(opened: OpenedPage): Promise<void> {
  try {
    await opened.page.cardGone;
  } catch {
    return;
  }

  opened.hold.endCard();
}
