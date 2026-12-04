import type { JSONObject } from '@heynixie/log/records';
import type { DirectResult, Prepared, ToolRun } from '@heynixie/tools/definition';
import type { AccountToolOptions } from './account-tool-options';
import { buildExpectedHash, buildExpectedWindow } from './build-expected-hash';
import type { PasswordRules } from './password-rules';
import { hasBadRules } from './password-rules';
import { isTabOrigin, readTabOrigin } from './read-account-target';
import { refuseAccount } from './refuse-account';

export interface SignUpPreparation {
  readonly input: JSONObject;
  readonly run: ToolRun;
  readonly tab: string;
  readonly group: string | undefined;
  readonly passwordRules: PasswordRules | undefined;
}

// Reads the tab and resolves the group before the decision, so a rule's `vaultGroups` matches on it.
// The tab's origin comes from the guest and becomes the new entry's one origin.
export async function prepareSignUpCall(
  options: AccountToolOptions,
  preparation: SignUpPreparation,
): Promise<DirectResult | Prepared> {
  if (hasBadRules(preparation.passwordRules)) {
    return refuseAccount(
      'BAD_RULES',
      'passwordRules.maxLength must be from 8 to 64, so nothing was made',
    );
  }

  const group = await options.service.readSignUpGroup(preparation.group);

  if (group === null) {
    return refuseAccount(
      'UNKNOWN_GROUP',
      `no group is named ${preparation.group ?? 'the default group'}; leave group out to use the default group`,
    );
  }

  const target = await readTabOrigin(options, {
    tab: preparation.tab,
    account: null,
    run: preparation.run,
  });

  if (!isTabOrigin(target)) {
    return target;
  }

  const expectation = {
    origin: target.origin,
    url: target.url,
    version: 0,
    group: group.shortID,
  };

  const call = {
    tool: 'account.sign_up',
    input: preparation.input,
    host: target.host,
    expectation,
    account: '',
  };

  options.expectations.set(buildExpectedHash(call), expectation);

  return {
    destinations: [target.host],
    entryGroup: group.shortID,
    expectURL: target.url,
    expectWindow: buildExpectedWindow(call),
  };
}
