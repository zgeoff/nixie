import { findURLHost, refuseTabGone, runComputerCall } from '@heynixie/connectors/computer';
import type { DirectResult, ToolRun } from '@heynixie/tools/definition';
import { refusePay } from './refuse-pay';
import type { PayToolOptions } from './types';

const readTimeoutMs = 30_000;

export interface PayTab {
  readonly guestTab: string;

  // the live origin, address and site of the tab's top frame
  readonly origin: string;
  readonly url: string;
  readonly host: string;

  // the checkout's total as `8.00 EUR`, or null when the page shows none
  readonly total: string | null;
}

export interface PayTabRequest {
  readonly tab: string;
  readonly run: ToolRun;
}

// Reads the tab a payment names, from the guest and never from the model: its origin and address,
// and the total on the page. A tab that shows no web page refuses the call.
export async function readPayTab(
  options: PayToolOptions,
  request: PayTabRequest,
): Promise<PayTab | DirectResult> {
  const guestTab = options.computer.computer.tabs.find(request.tab);

  if (guestTab === null) {
    return refuseTabGone(options.computer, request.tab);
  }

  const origin = await runComputerCall(options.computer, {
    run: request.run,
    namedURL: null,
    timeoutMs: readTimeoutMs,
    request: { op: 'origin', tab: guestTab },
  });

  if (origin.kind === 'refused') {
    return origin.result;
  }

  if (origin.reply.kind !== 'origin') {
    return refusePay('COMPUTER_FAILED', 'the browser answered with the wrong kind of reply');
  }

  const host = findURLHost(origin.reply.url);

  if (host === null) {
    return refusePay(
      'ORIGIN_MISMATCH',
      `tab ${request.tab} shows no web page, so it holds no checkout`,
    );
  }

  const total = await runComputerCall(options.computer, {
    run: request.run,
    namedURL: null,
    timeoutMs: readTimeoutMs,
    request: { op: 'total', tab: guestTab },
  });

  if (total.kind === 'refused') {
    return total.result;
  }

  if (total.reply.kind !== 'total') {
    return refusePay('COMPUTER_FAILED', 'the browser answered with the wrong kind of reply');
  }

  return {
    guestTab,
    origin: origin.reply.origin,
    url: origin.reply.url,
    host,
    total: total.reply.pageTotal,
  };
}

export function isPayTab(value: PayTab | DirectResult): value is PayTab {
  return 'guestTab' in value;
}
