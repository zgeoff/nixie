import { toCleanError } from '../fetch/to-clean-error.ts';
import { buildValueForms } from '../scrub/build-value-forms.ts';
import { scrubText } from '../scrub/scrub-text.ts';
import { SecretRefusedError } from '../secret-refused-error.ts';
import type { SecretScrub } from '../types.ts';
import type { HeldKeys } from './create-held-keys.ts';
import type { TypedValues } from './create-typed-values.ts';
import { openTypedValue } from './open-typed-value.ts';
import { toSecretKey } from './to-secret-key.ts';
import type { Browser, BrowserPage, FillRequest, SecretOwner, TypeReport } from './types.ts';

export interface PageFillPlan {
  readonly browser: Browser;
  readonly typed: TypedValues;
  readonly keys: HeldKeys;
  readonly scrub: SecretScrub;
  readonly owner: SecretOwner;
}

// Types each secret into the page a tab shows, and returns the page's text after. It asks the
// browser which site that is, and refuses before it spends a tap or opens a value.
export async function runPageFill(
  plan: PageFillPlan,
  fill: FillRequest,
  signal: AbortSignal,
): Promise<string> {
  const page = await plan.browser.readPage(fill.tab);

  if (page === null) {
    throw new SecretRefusedError('the tab is gone, so nixie typed nothing');
  }

  const strange = fill.fields.find(
    (field) =>
      field.use.binding.placement.kind !== 'typed' ||
      field.use.grant !== undefined ||
      !field.use.binding.origins.includes(page.origin),
  );

  if (strange !== undefined) {
    throw new SecretRefusedError(`this secret is not for ${page.origin}`);
  }

  const values = await readValues(plan, fill, signal);

  const release = plan.typed.hold(
    values.map((entry) => ({ tab: fill.tab, value: entry.value, origins: entry.origins })),
  );

  return typeHeld({ fill, page, values, release, signal });
}

interface OpenedValue {
  readonly control: string;
  readonly value: string;
  readonly origins: readonly string[];
}

async function readValues(
  plan: PageFillPlan,
  fill: FillRequest,
  signal: AbortSignal,
): Promise<readonly OpenedValue[]> {
  const opened: OpenedValue[] = [];

  for (const field of fill.fields) {
    const read = await field.use.source.read(signal);

    if (read.kind === 'missing') {
      throw new SecretRefusedError('there is no secret to type');
    }

    const value = await openTypedValue(read.value, () =>
      plan.keys.take(fill.actionID, toSecretKey(plan.owner, field.use.ref)),
    );

    // nixie must not go on knowing a locked value once the page is left
    if (!value.isLocked) {
      plan.scrub.add(value.value);
    }

    opened.push({
      control: field.control,
      value: value.value,
      origins: field.use.binding.origins,
    });
  }

  return opened;
}

interface HeldFill {
  readonly fill: FillRequest;
  readonly page: BrowserPage;
  readonly values: readonly OpenedValue[];
  readonly release: () => void;
  readonly signal: AbortSignal;
}

async function typeHeld(held: HeldFill): Promise<string> {
  const forms = held.values.flatMap((entry) => buildValueForms(entry.value));
  let report: TypeReport;

  try {
    // The last moment before the values leave this process.
    held.signal.throwIfAborted();
  } catch (error) {
    held.release();
    throw error;
  }

  try {
    report = await held.page.type({
      origin: held.page.origin,
      values: held.values,
      submit: held.fill.submit,
      signal: held.signal,
    });
  } catch (error) {
    // Nobody knows what is on the page, so the values stay known until the tab leaves it.
    void releaseWhenLeft(held);
    throw toCleanError(error, forms);
  }

  if (report.kind === 'refused') {
    held.release();
    throw new SecretRefusedError(scrubText(report.reason, forms));
  }

  void releaseWhenLeft(held);

  return scrubText(report.text, forms);
}

// A browser that can't say whether the tab left the page leaves the values known.
async function releaseWhenLeft(held: HeldFill): Promise<void> {
  try {
    await held.page.left;
  } catch {
    return;
  }

  held.release();
}
