import type { GuestReply } from '@heynixie/computer-wire';
import type { FillReport, OpenedFill } from '@heynixie/secrets';
import { ignoreRejection } from '@zgeoff/std';
import { startAct } from '../session/open-desktop.ts';
import type { Desktop, DesktopPlan } from '../session/open-desktop.ts';
import { openView } from './open-view.ts';
import type { BrowserView, Landing } from './types.ts';

interface LandingAsk {
  readonly receiptOrigin?: string;

  // the origins of a bank's check that may show over the page
  readonly paymentOrigins: readonly string[];
  readonly signal: AbortSignal;
}

export interface PagePorts {
  // For the secrets service, which gives the values once the guest has found every field.
  readonly fillPage: (fill: OpenedFill, view: BrowserView) => Promise<FillReport>;

  // Where the tab stands after a fill, once a bank's check over it is gone, 5 minutes at most.
  readonly readLanding: (view: BrowserView, asked: LandingAsk) => Promise<Landing>;

  // The page as one HTML file, with every input's value left out, for a fill that failed.
  readonly readPageCopy: (view: BrowserView, signal: AbortSignal) => Promise<Uint8Array>;
}

// The longest a bank's check over the page is waited out.
const BANK_LIMIT_MS = 5 * 60_000;

// What a feature that types into a page does with it. Each opens the desktop with the view's own
// opening, and touches only its tab.
export function createPagePorts(plan: DesktopPlan): PagePorts {
  return {
    fillPage: (fill, view) => runCounted(plan, () => runFill(plan, fill, view)),
    readLanding: (view, asked) =>
      runCounted(plan, async () => {
        const opened = await openView(plan, view);

        await using desktop = opened.desktop;

        const reply = await desktop.guest.ask(
          {
            kind: 'read-landing',
            ...opened.on,
            paymentOrigins: [...asked.paymentOrigins],
            ...(desktop.guest.readsReceipts && asked.receiptOrigin === view.origin
              ? { receiptOrigin: view.origin }
              : {}),
            timeLimitMs: BANK_LIMIT_MS,
          },
          { signal: asked.signal },
        );

        if (reply.kind !== 'landing') {
          throw buildSurprise('read-landing', reply);
        }

        return {
          origin: reply.origin,
          address: toBareAddress(reply.address),
          hasMoved: reply.hasMoved,
          hasPasswordField: reply.hasPasswordField,
          hasCardField: reply.hasCardField,
          bankCheck: reply.bankCheck,
          ...(reply.origin === view.origin && reply.text !== undefined ? { text: reply.text } : {}),
        };
      }),
    readPageCopy: (view, signal) =>
      runCounted(plan, async () => {
        const opened = await openView(plan, view);

        await using desktop = opened.desktop;

        const reply = await desktop.guest.ask({ kind: 'save-page', ...opened.on }, { signal });

        if (reply.kind !== 'file') {
          throw buildSurprise('save-page', reply);
        }

        return Uint8Array.fromBase64(reply.base64);
      }),
  };
}

// The assistant uses the desktop while one of these runs, as it does during an act of its own.
async function runCounted<T>(plan: DesktopPlan, run: () => Promise<T>): Promise<T> {
  const end = startAct(plan);

  try {
    return await run();
  } finally {
    end();
  }
}

interface FillState {
  // why secrets opened nothing, once it did not
  stopped: Extract<FillReport, { kind: 'stopped' }>['at'] | null;

  // ends when the tab leaves the page that holds the values, or null before nixie gave them
  left: Promise<void> | null;
}

async function runFill(
  plan: DesktopPlan,
  fill: OpenedFill,
  view: BrowserView,
): Promise<FillReport> {
  const opened = await openView(plan, view);

  const desktop = opened.desktop;
  const state: FillState = { stopped: null, left: null };

  try {
    const reply = await desktop.guest.ask(
      {
        kind: 'type-secrets',
        ...opened.on,
        values: [...fill.values],
        fields: [...fill.fields],
        ...(fill.cardFields === undefined ? {} : { cardFields: [...fill.cardFields] }),
        expect: [...fill.expect],
        submit: fill.submit,
      },
      {
        signal: fill.signal,
        openFill: async (page) => {
          const opening = await fill.open(page);

          if (opening.kind === 'stopped') {
            state.stopped = opening.at;

            return null;
          }

          state.left = page.left;

          return opening.values;
        },
      },
    );

    return toFillReport(reply, state);
  } finally {
    // The connection hears when the tab leaves the page. Until then the values stay held, so the
    // connection outlives the fill.
    if (state.left === null) {
      await desktop[Symbol.asyncDispose]();
    } else {
      ignoreRejection(closeAfter(state.left, desktop), 'the desktop is gone already');
    }
  }
}

function toFillReport(reply: GuestReply, state: FillState): FillReport {
  if (reply.kind === 'stopped') {
    return {
      kind: 'stopped',
      hasFilled: reply.mayHaveActed,
      at: state.stopped ?? { kind: 'changed' },
      page: null,
    };
  }

  if (reply.kind !== 'typed-secrets') {
    throw buildSurprise('type-secrets', reply);
  }

  const page = reply.text === null ? null : { text: reply.text };
  const at = state.stopped ?? reply.stoppedAt;

  return at === null
    ? { kind: 'filled', hasFilled: true, page: page ?? { text: '' } }
    : {
        kind: 'stopped',
        hasFilled: reply.hasFilled,
        at: {
          kind: at.kind,
          ...(at.control === undefined ? {} : { control: at.control }),
        },
        page,
      };
}

function buildSurprise(kind: string, reply: GuestReply): Error {
  return new Error(`the desktop answered ${kind} with ${reply.kind}`);
}

async function closeAfter(left: Promise<void>, desktop: Desktop): Promise<void> {
  await left;

  await desktop[Symbol.asyncDispose]();
}

function toBareAddress(address: string): string {
  return address.split(/[?#]/u, 1)[0] ?? '';
}
