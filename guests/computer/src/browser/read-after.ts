import type { ComputerReply, FillRole } from '@heynixie/wire/computer';
import { fillRoles } from '@heynixie/wire/computer';
import type { Page } from 'playwright-core';
import type { FrameFields } from './pick-field-roles';
import { pickFieldRoles } from './pick-field-roles';
import { readFrameFields, toOrigin } from './read-frame-fields';
import { readTabPage } from './read-tab-page';
import { refuseFill } from './refuse-fill';
import type { Tab } from './types';

const actionTimeoutMs = 10_000;

export interface AfterFill {
  readonly origin: string;
  readonly expectURL: string;
  readonly filled: readonly FillRole[];
  readonly pageTotal: string | null;
  readonly bankCheck: 'none' | 'passed' | 'timeout';
}

const textLimitBytes = 3 * 65_536;

export async function readAfter(id: string, tab: Tab, after: AfterFill): Promise<ComputerReply> {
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

  if (read.kind === 'failed') {
    return refuseFill('failed', after.origin, null, { hasFilled: true, stoppedAt: 'after_click' });
  }

  const hasPasswordField = await probePasswordField(page);
  const hasCardField = await probeCardField(page);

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
    hasCardField,
    pageTotal: after.pageTotal,
    bankCheck: after.bankCheck,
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

// whether any frame shows a field that names a card part, whatever its origin
async function probeCardField(page: Page): Promise<boolean> {
  const frames: readonly FrameFields[] = await readFrameFields(page);

  return frames.some((frame) =>
    frame.fields.some(
      (field) =>
        field.isVisible && /(?:^|\s)cc-(?:number|exp|csc)/iu.test(field.autocomplete ?? ''),
    ),
  );
}
