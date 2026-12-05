import type { JSONObject } from '@heynixie/log/records';
import type { DirectResult } from '@heynixie/tools/definition';
import type { ComputerReply } from '@heynixie/wire/computer';
import { match } from 'ts-pattern';
import { refusePay } from './refuse-pay';

type FillRefusal = Extract<ComputerReply, { kind: 'fill-refused' }>;

// The refusal the model reads for a card fill that stopped before its click. The report names each
// field and why it was or was not filled, and never holds a value.
export function pickPayRefusal(reply: FillRefusal, tab: string): DirectResult {
  const fields: JSONObject = {
    ...(reply.origin === null ? {} : { origin: reply.origin }),
    ...(reply.report === null ? {} : { report: reply.report }),
  };

  const stopped = reply.hasFilled
    ? 'so the fill stopped before the submit and the card fields are cleared'
    : 'so nothing was filled';

  return match(reply.reason)
    .with('origin_mismatch', () =>
      refusePay('ORIGIN_MISMATCH', `the tab moved to another origin, ${stopped}`, fields),
    )
    .with('page_changed', () =>
      refusePay(
        'PAGE_CHANGED',
        `the tab shows another page than the one this call was prepared for, ${stopped}. Read the page again and ask again`,
        fields,
      ),
    )
    .with('no_field', () =>
      refusePay(
        'NO_CARD_FIELD',
        'the page holds no card field that the fill may use, so nothing was filled. The report says why each field was skipped, and account.inspect with kind card shows the same',
        fields,
      ),
    )
    .with('cross_origin_submit', () =>
      refusePay(
        'CROSS_ORIGIN_SUBMIT',
        'the form posts to another origin, so nothing was filled. Check that the page is the real checkout',
        fields,
      ),
    )
    .with('tab_gone', () =>
      refusePay(
        'TAB_GONE',
        `tab ${tab} is gone, so nothing was filled. Open the page again`,
        fields,
      ),
    )
    .with('stale_element', () =>
      refusePay(
        'STALE_ELEMENT',
        `the submit control no longer holds its number, ${stopped}. Read the tab in snapshot mode and ask again`,
        fields,
      ),
    )
    .with('total_changed', () =>
      refusePay(
        'TOTAL_CHANGED',
        `the total on the page changed after the approval, ${stopped}. Nothing was submitted and nothing was charged. Read the page and ask again`,
        fields,
      ),
    )
    .with('failed', () =>
      refusePay(
        'FAILED',
        'the browser failed while it filled the form. The report says what it saw',
        fields,
      ),
    )
    .exhaustive();
}
