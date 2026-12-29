import { SendRefusedError } from '@heynixie/kernel';
import type { ActionID } from '@heynixie/kernel';
import { toSettledResult } from '@zgeoff/std';
import { match } from 'ts-pattern';
import { toCleanError } from '../fetch/to-clean-error.ts';
import { toUnsentError } from '../fetch/to-unsent-error.ts';
import { collectHiddenTexts } from '../parts/collect-hidden-texts.ts';
import { findTypedPlacement } from '../parts/find-typed-placement.ts';
import { pickFieldPart } from '../parts/pick-field-part.ts';
import type { FieldPart } from '../parts/pick-field-part.ts';
import { scrubText } from '../scrub/scrub-text.ts';
import type { ValueForm } from '../scrub/types.ts';
import { SecretRefusedError } from '../secret-refused-error.ts';
import type { PartHiding, SecretScrub, TypedPlacement } from '../types.ts';
import type { PageHold, TypedValues } from './create-typed-values.ts';
import { parseSecureOrigin } from './parse-secure-origin.ts';
import { pickFillPlace } from './pick-fill-place.ts';
import type { FillOpening, FillPage, FillReport, FoundPage, HeldFill, SecretUse } from './types.ts';

// Opens the sealed secrets of these refs with the key that the action may use, which then opens
// nothing more. It throws when there is none, and uses no key up once the signal has aborted.
export type OpenSealed = (
  actionID: ActionID,
  refs: readonly string[],
  signal: AbortSignal,
) => Promise<ReadonlyMap<string, string>>;

export interface PageFillPlan {
  readonly typed: TypedValues;
  readonly scrub: SecretScrub;
  readonly openSealed: OpenSealed;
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
}

// Types secrets into the page that a tab shows. The browser says where each control sits, and gets
// the values only once every one of them may go there.
export async function runPageFill(
  plan: PageFillPlan,
  fill: HeldFill,
  signal: AbortSignal,
  fillPage: FillPage,
): Promise<FillReport> {
  const state: FillState = { end: null, opened: null };

  // The page may show what an earlier fill typed there, also in a report that comes once it is left.
  const earlier = plan.typed.listForms(fill.tab);

  // Aborts once the browser has reported, so an opening it never waited for gives nothing.
  const over = new AbortController();

  const asked: { opening: Promise<FillOpening> | null } = { opening: null };

  const open = (page: FoundPage): Promise<FillOpening> => {
    if (asked.opening !== null || over.signal.aborted) {
      return Promise.reject(new SecretRefusedError('a fill opens its secrets once'));
    }

    const opening = openFields(
      { plan, fill, state, signal: AbortSignal.any([signal, over.signal]) },
      page,
    );

    asked.opening = opening;

    // The browser may never look at it, and its failure is kept in the state.
    void toSettledResult(opening);

    return opening;
  };

  try {
    return await readReport({ earlier, state, signal }, () =>
      fillPage({
        tab: fill.tab,
        values: fill.values,
        fields: fill.fields.map((field) => field.control),
        ...(fill.cardFields === undefined ? {} : { cardFields: fill.cardFields }),
        expect: fill.expect,
        submit: fill.submit,
        signal,
        open,
      }),
    );
  } finally {
    over.abort(new SecretRefusedError('the fill is over'));
  }
}

interface FillRun {
  readonly plan: PageFillPlan;
  readonly fill: HeldFill;
  readonly state: FillState;
  readonly signal: AbortSignal;
}

async function openFields(run: FillRun, page: FoundPage): Promise<FillOpening> {
  try {
    const opening = await readFields(run, page);

    if (opening.kind === 'stopped') {
      const report = { kind: 'stopped', hasFilled: false, at: opening.at, page: null } as const;

      run.state.end = { kind: 'stopped', report };
    }

    return opening;
  } catch (error) {
    run.state.end = { kind: 'failed', error };
    throw error;
  }
}

interface PlacedField {
  readonly control: string;
  readonly use: SecretUse;
  readonly placement: TypedPlacement;
  readonly part: FieldPart;
  readonly origins: readonly string[];
}

async function readFields(run: FillRun, page: FoundPage): Promise<FillOpening> {
  const fill = run.fill;
  const placed: PlacedField[] = [];
  const top = parseSecureOrigin(page.origin);

  if (top === null) {
    return { kind: 'stopped', at: { kind: 'site' } };
  }

  if (
    fill.submitOrigin !== undefined &&
    page.submitPostsTo !== undefined &&
    fill.submitOrigin !== page.submitPostsTo
  ) {
    return { kind: 'stopped', at: { kind: 'changed', control: fill.submit } };
  }

  for (const field of fill.fields) {
    const use = await field.held.readUse();

    const placement = findTypedPlacement(use.sites);

    if (use.grant !== undefined || placement === undefined) {
      throw new SecretRefusedError('this secret is never typed into a page');
    }

    const part = pickFieldPart(placement, field.held.part, field.held.expiryPart);

    const place = pickFillPlace(
      { control: field.control, sites: use.sites },
      { top, controls: page.controls, submitPostsTo: page.submitPostsTo ?? null },
      fill.attempt.destinations,
    );

    if (place.kind === 'stopped') {
      return place;
    }

    placed.push({ control: field.control, use, placement, part, origins: place.origins });
  }

  const values = await readValues(run, placed);

  const forms = values.flatMap((entry) => run.plan.scrub.buildForms(entry.value, entry.hide));

  // The last moment before the values leave this process.
  run.signal.throwIfAborted();

  // Kept with the hold in one step, so a browser that reports now still has the hold released.
  run.state.opened = {
    page,
    forms,
    hold: run.plan.typed.hold(values.map((entry) => ({ ...entry, tab: fill.tab }))),
  };

  return {
    kind: 'opened',
    values: values.map((entry) => ({ control: entry.control, value: entry.value })),
  };
}

interface OpenedValue {
  readonly control: string;
  readonly hide: PartHiding | undefined;
  readonly holdsTab: boolean;
  readonly isSealed: boolean;

  // of a value with parts, the one part that the field takes
  readonly value: string;
  readonly origins: readonly string[];
}

async function readValues(
  run: FillRun,
  placed: readonly PlacedField[],
): Promise<readonly OpenedValue[]> {
  const plan = run.plan;

  const present = new Map<string, string>();

  const sealed: string[] = [];

  for (const field of placed) {
    // Fields that take parts of one secret read and open it once.
    if (present.has(field.use.ref) || sealed.includes(field.use.ref)) {
      continue;
    }

    const read = await field.use.source.read(run.signal);

    match(read)
      .with({ kind: 'sealed' }, () => {
        sealed.push(field.use.ref);
      })
      .with({ kind: 'present' }, (found) => {
        present.set(field.use.ref, found.value);

        for (const hidden of collectHiddenTexts(found.value, field.placement)) {
          plan.scrub.add(hidden.text, { hide: hidden.hide });
        }
      })
      .with({ kind: 'missing' }, { kind: 'key-pair' }, () => {
        throw new SecretRefusedError('there is no secret to type', { why: 'missing' });
      })
      .exhaustive();
  }

  // A fill that is over uses up no key.
  run.signal.throwIfAborted();

  // The scrub's lasting list never gets what a key opened, which is known while it is on the page.
  const opened =
    sealed.length === 0
      ? null
      : await plan.openSealed(run.fill.attempt.actionID, sealed, run.signal);

  return placed.map((field) => {
    const value = present.get(field.use.ref) ?? opened?.get(field.use.ref);

    if (value === undefined) {
      throw new SecretRefusedError('there is no secret to type', { why: 'missing' });
    }

    return {
      control: field.control,
      hide: field.part.hide,
      holdsTab: field.placement.whileTyped === 'hold-tab',
      isSealed: sealed.includes(field.use.ref),
      value: field.part.readText(value),
      origins: field.origins,
    };
  });
}

interface ReportScope {
  readonly earlier: readonly ValueForm[];
  readonly state: FillState;
  readonly signal: AbortSignal;
}

async function readReport(scope: ReportScope, run: () => Promise<FillReport>): Promise<FillReport> {
  const earlier = scope.earlier;
  const state = scope.state;
  let report: FillReport;

  try {
    report = await run();
  } catch (error) {
    if (state.end?.kind === 'failed') {
      throw toUnsentError(state.end.error);
    }

    if (state.end !== null) {
      return state.end.report;
    }

    if (state.opened === null) {
      const cleaned = toCleanError(error, earlier);

      // Only the cut of the secret is known to have come before a value left. A refusal of the
      // browser's own says for itself.
      throw error === scope.signal.reason ? toUnsentError(cleaned) : cleaned;
    }

    // Nobody knows what is on the page, so the values stay known until the tab leaves it.
    void releaseWhenGone(state.opened);
    throw toOpenedError(toCleanError(error, [...earlier, ...state.opened.forms]));
  }

  if (state.end?.kind === 'failed') {
    throw toUnsentError(state.end.error);
  }

  if (state.end !== null) {
    return state.end.report;
  }

  const opened = state.opened;

  if (opened === null) {
    if (report.hasFilled) {
      throw new Error('the browser filled a page that it never described');
    }

    return scrubReport(report, earlier);
  }

  // Also when the browser says that it typed nothing, because a value it was given may be there.
  void releaseWhenGone(opened);

  return scrubReport(report, [...earlier, ...opened.forms]);
}

// A browser that can't say whether the tab left the page leaves the values known.
async function releaseWhenGone(opened: OpenedPage): Promise<void> {
  void freeTabWhenGone(opened);

  try {
    await opened.page.left;
  } catch {
    return;
  }

  opened.hold.release();
}

async function freeTabWhenGone(opened: OpenedPage): Promise<void> {
  try {
    await opened.page.secretGone;
  } catch {
    return;
  }

  opened.hold.freeTab();
}

// The browser had the values, so a refusal can't tell what it did with them.
function toOpenedError(error: Error): Error {
  return error instanceof SendRefusedError
    ? new SendRefusedError(error.message, { changed: 'unknown' })
    : error;
}

function scrubReport(report: FillReport, forms: readonly ValueForm[]): FillReport {
  return report.page === null
    ? report
    : { ...report, page: { text: scrubText(report.page.text, forms) } };
}
