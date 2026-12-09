import type { ContractClient } from '@heynixie/contract';
import { runCardPurchase } from './run-card-purchase';
import type { ReplyQueue } from './run-device-show';
import { runVaultSignIn } from './run-vault-sign-in';
import { runVaultSignUp } from './run-vault-sign-up';

type HarnessRequest = Parameters<typeof runVaultSignIn>[2] & Parameters<typeof runCardPurchase>[2];

interface AccountHandlerFacts {
  readonly client: ContractClient;
  readonly model: ReplyQueue;

  // asks nixie's harness for one of its operations
  readonly request: HarnessRequest;
  readonly siteURL: string;

  // the HTTPS harness checkout, which a card fill needs
  readonly checkoutURL: string;
}

// The control handlers of the sessions that sign in to an account, sign up for one and pay with a
// card from the vault, which each open a page of the harness site
export function buildAccountHandlers(facts: AccountHandlerFacts) {
  return {
    signInToAccount: (text: string) =>
      runVaultSignIn(
        facts.client,
        facts.model,
        (operation, args) => facts.request(operation, args),
        { siteURL: facts.siteURL, text },
      ),
    payWithCard: (text: string) =>
      runCardPurchase(
        facts.client,
        facts.model,
        (operation, args) => facts.request(operation, args),
        { siteURL: facts.checkoutURL, text },
      ),
    signUpForAccount: (text: string) =>
      runVaultSignUp(facts.client, facts.model, { siteURL: facts.siteURL, text }),
  };
}
