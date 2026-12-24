import { SecretRefusedError } from '../secret-refused-error.ts';
import { buildAuthorizeURL } from './build-authorize-url.ts';
import type { PendingSignIns } from './create-pending-sign-ins.ts';
import { createRandomText } from './create-random-text.ts';
import { findParamsRefusal } from './find-params-refusal.ts';
import { findSession } from './find-session.ts';
import { parsePendingSignIn } from './parse-pending-sign-in.ts';
import type { SignInsPlan } from './sign-ins-plan.ts';
import { toKeptSignIn } from './to-kept-sign-in.ts';
import type { BeginSignIn, BeginTx, BegunSignIn } from './types.ts';

// Starts a sign-in for the browser that asked, and returns the address of the provider's own page. It
// throws for one that nixie can't keep safe, so the action that asks changes nothing.
export async function runBegin(
  plan: SignInsPlan & { readonly store: Pick<PendingSignIns, 'writeAsked'> },
  holder: string,
  tx: BeginTx,
  asked: BeginSignIn,
): Promise<BegunSignIn> {
  const returnURL = plan.browsers?.returnURL ?? null;

  if (plan.browsers === null || returnURL === null) {
    throw new SecretRefusedError('nixie has no web address that a sign-in could return to');
  }

  const sessionID = findSession(tx.action, plan.browsers.sessionType);

  if (sessionID === null) {
    throw new SecretRefusedError('a sign-in starts from a browser that you signed in to nixie');
  }

  const { client, params, ...given } = asked;
  const clientRef = client.secret === undefined ? null : plan.findClientRef(holder, client.secret);

  if (client.secret !== undefined && clientRef === null) {
    throw new SecretRefusedError("the client's secret is not one that this feature keeps");
  }

  const pending = parsePendingSignIn({
    ...given,
    clientID: client.id,
    ...(clientRef === null ? {} : { clientRef }),
    actionID: tx.action.id,
    verifier: createRandomText(),
    redirectURI: returnURL,
    mayWiden: tx.action.widensAccess,
  });

  const paramsRefusal = findParamsRefusal(pending.provider.authorizeURL, params);

  if (paramsRefusal !== null) {
    throw new SecretRefusedError(paramsRefusal);
  }

  if (clientRef !== null) {
    const kept = await plan.readClient(tx.wired, clientRef);

    const site = new URL(pending.provider.tokenURL).origin;

    if (kept.kind === 'missing' || kept.origins?.length !== 1 || kept.origins[0] !== site) {
      throw new SecretRefusedError(
        "a client's secret has the placement client, and the token site as its only origin",
      );
    }
  }

  if (pending.replaces !== undefined) {
    await plan.checkReplace(tx, holder, pending.replaces, {
      sites: pending.sites,
      signIn: toKeptSignIn(pending, null),
    });
  }

  const state = createRandomText();

  const begun = await plan.store.writeAsked(tx.wired, { holder, sessionID, state, pending });

  return {
    ...begun,
    authorizeURL: buildAuthorizeURL({
      authorizeURL: pending.provider.authorizeURL,
      clientID: pending.clientID,
      redirectURI: returnURL,
      state,
      verifier: pending.verifier,
      scopes: pending.scopes,
      ...(params === undefined ? {} : { params }),
      ...(pending.resource === undefined ? {} : { resource: pending.resource }),
    }),
  };
}
