import type { JSONObject } from '@heynixie/log/records';
import type { DirectResult, Prepared, ToolRun } from '@heynixie/tools/definition';
import type { AccountToolOptions } from './account-tool-options';
import { buildExpectedHash, buildExpectedWindow } from './build-expected-hash';
import { isAccountTarget, readAccountTarget } from './read-account-target';
import { refuseAccount } from './refuse-account';

export interface AccountCallPreparation {
  readonly tool: string;
  readonly input: JSONObject;
  readonly run: ToolRun;
  readonly tab: string;
  readonly account: string;

  // true for add_origin, which needs a tab on an origin the entry does not hold yet
  readonly isNewOrigin: boolean;

  // true for rotate, which changes only the password of an account the assistant made
  readonly isOwnRequired?: boolean;
}

// Reads the entry and the tab before the decision, and keeps what it read for the attempt. The
// entry's version goes inside the hashed call, so an approval covers this version of the entry
// alone, and the tool takes no origin: it is the one the guest reports for the tab.
export async function prepareAccountCall(
  options: AccountToolOptions,
  preparation: AccountCallPreparation,
): Promise<DirectResult | Prepared> {
  const target = await readAccountTarget(options, {
    tab: preparation.tab,
    account: preparation.account,
    run: preparation.run,
  });

  if (!isAccountTarget(target)) {
    return target;
  }

  if (preparation.isOwnRequired === true && !target.entry.isAssistantOwned) {
    return refuseAccount(
      'NOT_OWN_ACCOUNT',
      `${preparation.account} is not an account you made, so you cannot rotate its password. Ask the user to change it in the vault`,
    );
  }

  const holdsOrigin = target.entry.origins.includes(target.origin);

  if (preparation.isNewOrigin && holdsOrigin) {
    return refuseAccount(
      'ORIGIN_KNOWN',
      `${preparation.account} holds the origin ${target.origin} already`,
      { origin: target.origin },
    );
  }

  if (!preparation.isNewOrigin && !holdsOrigin) {
    return refuseAccount(
      'ORIGIN_MISMATCH',
      `tab ${preparation.tab} shows ${target.origin}, which is none of the origins of ${preparation.account}. ` +
        'If the site signs in on this origin, call account.add_origin on this tab first',
      { origin: target.origin },
    );
  }

  const expectation = {
    origin: target.origin,
    url: target.url,
    version: target.entry.version,
    group: null,
  };

  const call = {
    tool: preparation.tool,
    input: preparation.input,
    host: target.host,
    expectation,
    account: preparation.account,
  };

  options.expectations.set(buildExpectedHash(call), expectation);

  return {
    destinations: [target.host],
    entryGroup: target.entry.groupShortID,
    expectURL: target.url,
    expectWindow: buildExpectedWindow(call),

    // a call that fills the secret of a locked entry asks whatever a rule says, and takes the
    // owner's fresh tap, because only that tap opens the secret
    ...(!preparation.isNewOrigin && target.entry.isLocked ? { alwaysAsk: true } : {}),
  };
}
