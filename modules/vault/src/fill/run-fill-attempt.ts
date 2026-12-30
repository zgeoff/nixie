import type { StagedFile } from '@heynixie/files';
import { SendRefusedError } from '@heynixie/kernel';
import type { AttemptContext } from '@heynixie/kernel';
import type { FillReport, FillRequest } from '@heynixie/secrets';
import { toSettledResult } from '@zgeoff/std';
import { refuseVault } from '../entry/vault-refusal.ts';
import type { Refused } from '../entry/vault-refusal.ts';
import type {
  FillControls,
  FillIntent,
  FillPurpose,
  FilledField,
  PageView,
  VaultBrowser,
  VaultPlan,
  VaultScope,
} from '../types.ts';
import { hasLeftForm } from './fill-result.ts';
import { readFillTarget } from './read-fill-target.ts';

export interface FillParts<View extends PageView> extends Pick<VaultPlan, 'files' | 'secrets'> {
  readonly browser: VaultBrowser<View>;
}

// The page of a fill that failed, stored and not yet a file.
export interface FailedPage {
  readonly staged: StagedFile;
  readonly fields: readonly FilledField[];
}

// One that stopped once something was typed is cut off, because the site may have it.
interface StoppedFill {
  readonly kind: 'cut-off' | 'unsent';
  readonly refusal: Refused;
  readonly page: FailedPage | null;
}

export interface PressedFill {
  readonly kind: 'pressed';
  readonly hasMoved: boolean;
  readonly hasPasswordField: boolean;
  readonly address: string;
  readonly text: string;

  // what became of each field
  readonly fields: readonly FilledField[];

  // null when the page left the form, or when nixie could make no copy of it
  readonly page: FailedPage | null;
}

export type FillAttempt = PressedFill | StoppedFill;

// Types into the page as it was approved and presses the control, then looks where the page went.
export async function runFillAttempt<View extends PageView>(
  parts: FillParts<View>,
  intent: FillIntent,
  context: AttemptContext<VaultScope>,
): Promise<FillAttempt> {
  const ready = await context.read((tx) => readFillTarget(parts.browser, tx, intent));

  if (ready.kind === 'refused') {
    return { kind: 'unsent', refusal: ready, page: null };
  }

  const view = ready.view;
  const entry = ready.entry;
  const [held] = entry.refs;
  const made = intent.purpose === 'change-password' ? entry.nextRef : (held ?? null);

  if (entry.version !== intent.version || held === undefined || made === null) {
    return {
      kind: 'unsent',
      refusal: refuseVault(
        'entry-changed',
        `“${ready.words.label}” changed after this was asked for, so nothing was filled. Ask again.`,
      ),
      page: null,
    };
  }

  const seal = (ref: string) => (control: string) => ({ control, secret: parts.secrets.seal(ref) });
  const username = ready.words.username ?? '';

  const request: FillRequest = {
    attempt: context,
    tab: view.tab,
    values: ready.controls.username.map((control) => ({ control, value: username })),
    fields: [
      ...ready.controls.password.map(seal(held)),
      ...ready.controls.newPassword.map(seal(made)),
    ],
    submit: intent.submit,
    submitOrigin: ready.submitOrigin,
  };

  const report = await parts.browser.fillPage(request, view);

  if (report.kind === 'stopped') {
    return {
      kind: report.hasFilled ? 'cut-off' : 'unsent',
      refusal: refuseStop(report),
      page: await readFailedPage(parts, view, buildFields(view, null), context),
    };
  }

  const fields = buildFields(view, ready.controls);

  const landing = await readLanding(parts.browser, view, intent.purpose, context.signal);
  const isDenied = await probeDenied(context, landing.address);

  const pressed = {
    kind: 'pressed' as const,
    hasMoved: landing.hasMoved,
    hasPasswordField: landing.hasPasswordField,
    address: isDenied ? 'a site that a rule denies' : landing.address,
    text: isDenied ? '' : report.page.text,
    fields,
  };

  return {
    ...pressed,
    page: hasLeftForm(pressed) ? null : await readFailedPage(parts, view, fields, context),
  };
}

function refuseStop(report: Extract<FillReport, { kind: 'stopped' }>): Refused {
  const typed = report.hasFilled
    ? 'Something was typed by then, so the site may have it.'
    : 'Nothing was filled.';

  return report.at.kind === 'site'
    ? refuseVault(
        'wrong-site',
        `The tab shows another site than the one this was asked for. ${typed}`,
      )
    : refuseVault(
        'page-changed',
        `The page changed since the view that this was asked for. ${typed} Read the page again.`,
      );
}

// A page that gives no copy never fails the call.
async function readFailedPage<View extends PageView>(
  parts: Pick<FillParts<View>, 'browser' | 'files'>,
  view: View,
  fields: readonly FilledField[],
  context: Pick<AttemptContext<VaultScope>, 'signal'>,
): Promise<FailedPage | null> {
  const staged = await toSettledResult(
    (async () => {
      const bytes = await parts.browser.readPageCopy(view, context.signal);

      return parts.files.stage({ name: 'page.html', mediaType: 'text/html', bytes });
    })(),
  );

  return staged.status === 'fulfilled' ? { staged: staged.value, fields } : null;
}

// With no controls, none of them was filled.
function buildFields(
  view: Pick<PageView, 'fields'>,
  controls: FillControls | null,
): readonly FilledField[] {
  const filled = controls === null ? [] : Object.values(controls).flat();

  return view.fields.map((field) => ({
    control: field.control,
    role: field.role,
    isFilled: filled.includes(field.control),
    skipped: field.skipped,
  }));
}

const UNSEEN: Readonly<Record<FillPurpose, string>> = {
  'sign-in': '',
  'sign-up': ' The entry stays pending in the vault until its first sign-in.',
  'change-password':
    ' The vault keeps both the old password and the new one. Sign in with vault_sign_in to find out which one works.',
};

// The browser proves only that its look at the page did nothing. The fill before it may have.
async function readLanding<View extends PageView>(
  browser: Pick<VaultBrowser<View>, 'readLanding'>,
  view: View,
  purpose: FillPurpose,
  signal: AbortSignal,
) {
  try {
    return await browser.readLanding(view, { paymentOrigins: [], signal });
  } catch {
    throw new SendRefusedError(
      `nixie typed and submitted, and then could not see where the page went, so the site may have taken it. Read the page to see where it stands.${UNSEEN[purpose]}`,
      { changed: 'unknown' },
    );
  }
}

// Whether a rule denies the site that the submit led to. A page of no web address is on none.
async function probeDenied(
  context: Pick<AttemptContext<VaultScope>, 'checkDestination'>,
  address: string,
): Promise<boolean> {
  const url = URL.parse(address);
  const site = url?.protocol === 'blob:' ? url.origin : address;

  if (!/^https?:/u.test(site)) {
    return false;
  }

  const ruling = await context.checkDestination(site);

  return ruling.kind === 'deny';
}
