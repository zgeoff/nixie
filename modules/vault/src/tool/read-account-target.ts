import { findURLHost, refuseTabGone, runComputerCall } from '@heynixie/connectors/computer';
import type { DirectResult, ToolRun } from '@heynixie/tools/definition';
import type { EntryFacts } from '../entry/read-entry-facts';
import type { AccountToolOptions } from './account-tool-options';
import { refuseAccount } from './refuse-account';

const originTimeoutMs = 30_000;

export interface AccountTarget {
  readonly entry: EntryFacts;
  readonly guestTab: string;

  // the live origin and address of the tab's top frame
  readonly origin: string;
  readonly url: string;
  readonly host: string;
}

export interface AccountTargetRequest {
  readonly tab: string;
  readonly account: string;
  readonly run: ToolRun;
}

// Reads the entry and the tab a call names before its decision: the entry must be a live password,
// and the tab's origin comes from the guest, never from the model. A refusal ends the call with no
// card.
export async function readAccountTarget(
  options: AccountToolOptions,
  request: AccountTargetRequest,
): Promise<AccountTarget | DirectResult> {
  const entry = await options.service.readEntryFacts(request.account);

  if (entry === null) {
    return refuseAccount(
      'UNKNOWN_ACCOUNT',
      `no account has the ID ${request.account}; account.list shows the accounts you can use`,
    );
  }

  if (entry.kind === 'card') {
    return refuseAccount(
      'WRONG_KIND',
      `${request.account} is a card, which this tool does not fill`,
    );
  }

  if (entry.state === 'forgotten') {
    return refuseAccount(
      'ACCOUNT_FORGOTTEN',
      `${request.account} was forgotten, so it holds no password`,
    );
  }

  const guestTab = options.computer.computer.tabs.find(request.tab);

  if (guestTab === null) {
    return refuseTabGone(options.computer, request.tab);
  }

  const outcome = await runComputerCall(options.computer, {
    run: request.run,
    namedURL: null,
    timeoutMs: originTimeoutMs,
    request: { op: 'origin', tab: guestTab },
  });

  if (outcome.kind === 'refused') {
    return outcome.result;
  }

  if (outcome.reply.kind !== 'origin') {
    return refuseAccount('COMPUTER_FAILED', 'the browser answered with the wrong kind of reply');
  }

  const host = findURLHost(outcome.reply.url);

  if (host === null) {
    return refuseAccount(
      'ORIGIN_MISMATCH',
      `tab ${request.tab} shows no web page, so it holds no sign-in form of ${request.account}`,
      { origin: outcome.reply.origin },
    );
  }

  return { entry, guestTab, origin: outcome.reply.origin, url: outcome.reply.url, host };
}

export function isAccountTarget(value: AccountTarget | DirectResult): value is AccountTarget {
  return 'entry' in value;
}
