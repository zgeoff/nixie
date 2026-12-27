import type { GuestAsk } from '@heynixie/computer-wire';
import type { Files } from '@heynixie/files';
import type { AttemptContext } from '@heynixie/kernel';
import { buildActOperation } from '../act/build-act-operation.ts';
import type { ActFields, ActOperation, Acted } from '../act/build-act-operation.ts';
import { buildRefused } from '../act/refuse-act.ts';
import { toActRefused } from '../act/to-act-refused.ts';
import type { ActRefused } from '../act/types.ts';
import { SOLVE_LIMIT_MS } from '../challenge/types.ts';
import { ACT_LIMIT_MS, TAKEN_OVER } from '../constants.ts';
import { openDesktop } from '../session/open-desktop.ts';
import type { DesktopPlan } from '../session/open-desktop.ts';
import type { SavedPage } from '../state/read-view.ts';
import type { ComputerScope } from '../types.ts';
import { pageView } from './page-view.ts';
import type { PageView } from './page-view.ts';
import { runPageAsk } from './run-page-ask.ts';
import type { PageAsk, PageAskPlan } from './run-page-ask.ts';
import type { PageRead } from './types.ts';
import { writePage } from './write-page.ts';
import type { LeftOut } from './write-page.ts';

export interface ActPlan extends PageAskPlan {
  readonly desktop: DesktopPlan;
  readonly files: Files;
}

export interface AskedPage {
  readonly ask: GuestAsk;

  // The view that the act was decided on, whose tab must still belong to the guest that opened it.
  readonly view: SavedPage | null;

  readonly saved?: never;

  // One control to picture first. Its picture is the one that the answer shows.
  readonly picture?: GuestAsk;
}

// Another part of a view that is saved already, which needs no desktop.
export interface AskedSaved {
  readonly saved: PageView;
}

export interface PageOperation<Input extends object> extends ActFields<Input> {
  // Reads what to ask of the browser, or why not to.
  readonly readAsk: (
    context: AttemptContext<ComputerScope>,
    input: Input,
  ) => Promise<ActRefused | AskedPage | AskedSaved>;
  readonly as?: (input: Input) => 'controls' | 'text';
  readonly showsPicture?: true;
  readonly leavesOut?: LeftOut;
}

type PageValue = PageRead | { readonly kind: 'saved'; readonly view: PageView };

// An act of the browser that answers with the page that follows it, saved as a view.
export function buildPageOperation<Input extends object>(
  plan: ActPlan,
  spec: PageOperation<Input>,
): ActOperation<Input, PageView, PageValue> {
  return buildActOperation<Input, PageView, PageValue>({
    // An answer from the solver comes on top of the act itself.
    timeLimitMs: ACT_LIMIT_MS + (plan.solver === null ? 0 : SOLVE_LIMIT_MS),

    // The solver charges for an answer, and doesn't say how much.
    ...(plan.solver === null ? {} : { price: null }),
    ...spec,
    output: pageView,
    attempt: async (context, input, by) => {
      const result = await runPageAttempt(plan, spec, context, input);

      if (!context.signal.aborted && result.kind === 'acted' && result.value.kind === 'page') {
        plan.desktop.acts.pendingPageActionID = by.actionID;
      }

      return result;
    },
    onRecord: (by) => {
      // A worker read waits for this transaction to commit or roll back.
      if (plan.desktop.acts.pendingPageActionID === by.actionID) {
        plan.desktop.acts.pendingPageActionID = null;
      }
    },
    write: (tx, written) => {
      const value = written.value;

      if (value.kind === 'saved') {
        return Promise.resolve(value.view);
      }

      return writePage(tx, plan.files, {
        by: written.by,
        read: value,
        as: spec.as?.(written.input) ?? 'controls',
        leavesOut: spec.leavesOut ?? 'nothing',
        showsPicture: spec.showsPicture === true,
        run: plan.desktop.run,
      });
    },
  });
}

async function runPageAttempt<Input extends object>(
  plan: ActPlan,
  spec: PageOperation<Input>,
  context: AttemptContext<ComputerScope>,
  input: Input,
): Promise<ActRefused | Acted<PageValue>> {
  const asked = await spec.readAsk(context, input);

  if ('kind' in asked) {
    return asked;
  }

  if (asked.saved !== undefined) {
    return { kind: 'acted', value: { kind: 'saved', view: asked.saved } };
  }

  // The connection must outlive an interrupted read to close a denied page.
  await using desktop = await openDesktop(plan.desktop, context, spec.opens);

  if (asked.view !== null && asked.view.guest !== desktop.guest.guest) {
    return toActRefused({ reason: 'gone', mayHaveActed: false });
  }

  const request = {
    desktop,
    cleanupSignal: context.signal,
    isOwn: spec.opens === 'own',
    ask: asked.ask,
    ...(asked.picture === undefined ? {} : { picture: asked.picture }),
  };

  const read = await runOnDesktop(plan, context, request);

  return read.kind === 'refused' ? read : { kind: 'acted', value: read };
}

async function runOnDesktop(
  plan: ActPlan,
  context: AttemptContext<ComputerScope>,
  request: PageAsk,
): Promise<ActRefused | PageRead> {
  if (request.ask.kind !== 'open') {
    return runPageAsk(plan, context, request);
  }

  const acts = plan.desktop.acts;

  const opening = new AbortController();

  acts.opening = opening;

  try {
    const signal = AbortSignal.any([context.signal, opening.signal]);

    // The hold may have committed between claiming the lane and registering the open.
    const holds = await context.read((tx) => tx.readHolds());

    if (holds.some((hold) => hold.reason.kind === 'feature' && hold.reason.reason === TAKEN_OVER)) {
      opening.abort('take-over');
    }

    signal.throwIfAborted();

    return await runPageAsk(plan, { ...context, signal }, request);
  } catch (error) {
    if (!opening.signal.aborted || context.signal.aborted || error !== opening.signal.reason) {
      throw error;
    }

    return buildRefused('taken-over', 'A person asked to take over. The tab may already be open.');
  } finally {
    if (acts.opening === opening) {
      delete acts.opening;
    }
  }
}
