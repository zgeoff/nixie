import type { DirectResult } from '@heynixie/tools/definition';
import type { FillReply } from '@heynixie/wire/computer';
import { match } from 'ts-pattern';
import { buildFilledMessage } from './build-filled-message';
import { buildRotateFilledMessage } from './build-rotate-filled-message';
import { buildSignUpFilledMessage } from './build-sign-up-filled-message';
import { refuseAccount } from './refuse-account';

export interface FillResultFacts {
  readonly tool: 'account.sign_in' | 'account.sign_up' | 'account.rotate';
  readonly tab: string;
  readonly account: string;
  readonly isAssistantOwned: boolean;
  readonly isMailOn: boolean;
  readonly ownerName: string;
}

// Maps the guest's reply to a fill into the result the model reads: a refusal that names the reason,
// or the status by what the page did after the submit. The page's text is the site's own words, so
// the tool declares it untrusted.
export function pickFillResult(reply: FillReply, facts: FillResultFacts): DirectResult {
  if (!reply.ok) {
    return pickRefusal(reply, facts);
  }

  const status = match({
    tool: facts.tool,
    isNavigated: reply.isNavigated,
    hasPasswordField: reply.hasPasswordField,
  })
    .with({ isNavigated: false }, () => 'filled' as const)
    .with({ tool: 'account.rotate' }, () => 'changed' as const)
    .with({ hasPasswordField: true }, () => 'next_step' as const)
    .otherwise(() => 'signed_in' as const);

  const page = {
    tab: facts.tab,
    url: reply.page.url,
    fields: [...reply.filled],
    part: 1,
    parts: 1,
    text: reply.page.text,
  };

  return status === 'filled'
    ? {
        result: {
          status,
          ...page,
          message: pickFilledMessage(facts),
          ...(reply.report === null ? {} : { report: reply.report }),
        },
      }
    : { result: { status, ...page } };
}

function pickRefusal(
  reply: Extract<FillReply, { ok: false }>,
  facts: FillResultFacts,
): DirectResult {
  const fields = {
    ...(reply.origin === null ? {} : { origin: reply.origin }),
    report: reply.report,
  };

  // the page can change between 2 fields, so these refusals can come after a field was filled
  const stopped = reply.hasFilled
    ? 'so the fill stopped before the submit'
    : 'so nothing was filled';

  return match(reply.reason)
    .with('origin_mismatch', () =>
      refuseAccount(
        'ORIGIN_MISMATCH',
        `the tab moved to another origin, ${stopped}. Open the sign-in page of ${facts.account} again`,
        fields,
      ),
    )
    .with('page_changed', () =>
      refuseAccount(
        'PAGE_CHANGED',
        `the tab shows another page than the one this call was prepared for, ${stopped}. Read the page again and ask again`,
        fields,
      ),
    )
    .with('no_field', () =>
      refuseAccount(
        'NO_FIELD',
        'the page holds no field that the fill may use, so nothing was filled. The report says why each field was skipped',
        fields,
      ),
    )
    .with('cross_origin_submit', () =>
      refuseAccount(
        'CROSS_ORIGIN_SUBMIT',
        'the form posts to another origin, so nothing was filled. Check that the page is the real sign-in page',
        fields,
      ),
    )
    .with('tab_gone', () =>
      refuseAccount(
        'TAB_GONE',
        `tab ${facts.tab} is gone, so nothing was filled. Open the page again`,
        fields,
      ),
    )
    .with('stale_element', () =>
      refuseAccount(
        'STALE_ELEMENT',
        `the submit control no longer holds its number, ${stopped}. Read the tab in snapshot mode and ask again`,
        fields,
      ),
    )
    .with('total_changed', () =>
      refuseAccount(
        'TOTAL_CHANGED',
        `the total on the page changed, ${stopped}. Read the page again and ask again`,
        fields,
      ),
    )
    .with('failed', () =>
      refuseAccount(
        'FAILED',
        'the browser failed while it filled the form. The report says what it saw',
        fields,
      ),
    )
    .exhaustive();
}

function pickFilledMessage(facts: FillResultFacts): string {
  return match(facts.tool)
    .with('account.sign_in', () => buildFilledMessage(facts))
    .with('account.sign_up', () => buildSignUpFilledMessage(facts))
    .with('account.rotate', () => buildRotateFilledMessage())
    .exhaustive();
}
