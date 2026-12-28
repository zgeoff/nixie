import { SecretRefusedError } from '../secret-refused-error.ts';
import { pickReach } from '../service/pick-reach.ts';
import { toDefaultSignIn } from '../service/to-default-sign-in.ts';
import { GrantFailureError } from '../use/grant-failure-error.ts';
import { sendGrant } from '../use/send-grant.ts';
import type { GrantReply } from '../use/send-grant.ts';
import { sendLostRevoke } from '../use/send-lost-revoke.ts';
import type { GrantSite } from '../use/types.ts';
import { addTokens } from './add-tokens.ts';
import type { FoundSignIn, PendingSignIns } from './create-pending-sign-ins.ts';
import { findReplaceRefusal } from './find-replace-refusal.ts';
import { isAccountLeaving } from './is-account-leaving.ts';
import { isSameAccount } from './is-same-account.ts';
import { logFailure } from './log-failure.ts';
import { parseTokenAnswer } from './parse-token-answer.ts';
import type { KeptTokens } from './parse-token-answer.ts';
import type { SignInsPlan } from './sign-ins-plan.ts';
import { toKeptSignIn } from './to-kept-sign-in.ts';
import type { FinishedSignIn, SignInAccount, SignInFailure } from './types.ts';

type Kept =
  | { readonly kind: 'kept' }

  // the sign-in was ended or forgotten while the provider answered
  | { readonly kind: 'gone' }
  | { readonly kind: 'leaving' }
  | { readonly kind: 'refused'; readonly reason: SignInFailure };

export interface CodeTrades {
  // Trades a return's code for a token, and keeps the token or says why not.
  readonly trade: (found: FoundSignIn, sessionID: string, code: string) => Promise<FinishedSignIn>;

  // Ends a sign-in that failed, and answers its return.
  readonly refuse: (found: FoundSignIn, reason: SignInFailure) => Promise<FinishedSignIn>;

  // Ends a sign-in that failed and tells its feature. False when it had ended already.
  readonly endFailed: (signIn: string, holder: string, reason: SignInFailure) => Promise<boolean>;
}

// What becomes of a sign-in once you came back from the provider's page.
export function createCodeTrades(plan: SignInsPlan, store: PendingSignIns): CodeTrades {
  // Ends a sign-in that failed and tells its feature. False when it had ended already.
  const endFailed = (signIn: string, holder: string, reason: SignInFailure): Promise<boolean> =>
    plan.getContext().write(async (tx) => {
      const isEnded = await store.writeEnded(tx.wired, signIn, reason);

      if (isEnded) {
        try {
          await plan.findHooks(holder)?.onFailed(tx.wired, { signIn, reason });
        } catch (error) {
          logFailure(plan.getContext(), 'secrets.sign-in-hook-failed', error);
        }
      }

      return isEnded;
    });

  const buildSite = (found: FoundSignIn): GrantSite => {
    const pending = found.pending;
    const context = plan.getContext();
    const clientRef = pending.clientRef;

    const client =
      clientRef === undefined
        ? null
        : { read: () => context.read((tx) => plan.readClient(tx.wired, clientRef)) };

    return {
      ...toDefaultSignIn(toKeptSignIn(pending, null), client),
      openNetwork: (asked) =>
        context.openNetwork({
          feature: found.holder.slice(0, found.holder.indexOf('/')),
          work: asked.work,
          reaches: [
            pickReach({
              origin: asked.origin,
              sites: pending.sites,
              within: pending.within,
              coveredBy: pending.actionID,
            }),
          ],
          runsWhileHeld: asked.runsWhileHeld,
          signal: asked.signal,
        }),
    };
  };

  // Ends a token that nixie won't keep, unless that would end another sign-in too. The sign-in has
  // failed already, so what the provider makes of it changes nothing.
  const revokeUnkept = (
    found: FoundSignIn,
    token: string,
    account: SignInAccount | undefined,
  ): Promise<void> => {
    const context = plan.getContext();
    const pending = found.pending;

    return sendLostRevoke({ clock: context.clock, scrub: plan.scrub }, buildSite(found), {
      token,
      runsWhileHeld: true,
      signal: new AbortController().signal,
      readIsShared: () =>
        context.read((tx) =>
          store.readIsShared(tx.wired, { clientID: pending.clientID, account }, pending.replaces),
        ),
    });
  };

  const keepToken = (found: FoundSignIn, sessionID: string, tokens: KeptTokens): Promise<Kept> =>
    plan.getContext().write(async (tx): Promise<Kept> => {
      const pending = found.pending;
      const signIn = toKeptSignIn(pending, tokens.account?.subject ?? null);

      const isPending = await store.readIsPending(tx.wired, found);

      if (!isPending) {
        return { kind: 'gone' };
      }

      const isOpen = await plan.browsers?.isSessionOpen(tx.wired, sessionID);

      if (isOpen !== true) {
        return { kind: 'refused', reason: 'not-kept' };
      }

      const grants = await plan.readGrants(tx.wired);

      const refusal = findReplaceRefusal(grants, pending, signIn);

      if (refusal !== null) {
        return { kind: 'refused', reason: refusal };
      }

      if (isAccountLeaving(grants, signIn)) {
        return { kind: 'leaving' };
      }

      const ref = await plan.keep(tx.wired, found.holder, {
        value: tokens.refreshToken,
        label: tokens.account?.email ?? new URL(pending.provider.tokenURL).hostname,
        sites: pending.sites,
        signIn,
        actionID: pending.actionID,
        replaces: pending.replaces,

        // A token for the same account replaces the old one as a renewal does, so a damaged old one
        // stays. With no proof that the account is the same, the old one goes even when damaged.
        old:
          pending.replaces !== undefined &&
          isSameAccount(grants.sites.get(pending.replaces), signIn)
            ? 'dropped'
            : 'forgotten',
      });

      await store.writeEnded(tx.wired, found.signIn, 'signed-in');

      await plan.findHooks(found.holder)?.onSignedIn(tx.wired, {
        signIn: found.signIn,
        ref,
        account: tokens.account,
        scopes: tokens.scopes,
        endsAtMs: tokens.endsAtMs,
      });

      return { kind: 'kept' };
    });

  const writeToken = async (
    found: FoundSignIn,
    sessionID: string,
    tokens: KeptTokens,
  ): Promise<Exclude<Kept, { kind: 'leaving' }>> => {
    let kept: Kept;

    try {
      kept = await keepToken(found, sessionID, tokens);
    } catch (error) {
      logFailure(plan.getContext(), 'secrets.sign-in-not-kept', error);

      return { kind: 'refused', reason: 'not-kept' };
    }

    if (kept.kind !== 'leaving') {
      return kept;
    }

    // The provider may end this token with the old one, so it is never kept. Once the wait is over,
    // the next try works.
    const signIn = toKeptSignIn(found.pending, tokens.account?.subject ?? null);

    await plan.waitForRemovals(() =>
      plan.getContext().read((tx) => store.readIsLeaving(tx.wired, signIn)),
    );

    return { kind: 'refused', reason: 'removal-under-way' };
  };

  // Trades the code once. not-sent says that nothing left nixie, so the same return may try again.
  const sendCode = async (
    found: FoundSignIn,
    code: string,
  ): Promise<GrantReply | 'gone' | 'not-sent' | Extract<SignInFailure, `provider-${string}`>> => {
    const pending = found.pending;
    const context = plan.getContext();
    const mark = { isWritten: false, isGone: false };

    plan.scrub.add(code);
    plan.scrub.add(pending.verifier);

    try {
      return await sendGrant({ clock: context.clock, scrub: plan.scrub }, buildSite(found), {
        work: 'secrets.sign-in',
        url: pending.provider.tokenURL,
        token: {
          grant_type: 'authorization_code',
          code,
          redirect_uri: pending.redirectURI,
          code_verifier: pending.verifier,
        },

        // You are at the page, so a pause doesn't stop you.
        runsWhileHeld: true,
        signal: new AbortController().signal,

        // From here the provider may have the code, so the store says so before anything leaves.
        beforeSend: async () => {
          mark.isWritten = await context.write(async (tx) => {
            const pendingHere = await store.readIsPending(tx.wired, found);

            return pendingHere ? store.writeSent(tx.wired, found.signIn, true) : false;
          });

          if (!mark.isWritten) {
            mark.isGone = true;
            throw new SecretRefusedError('this sign-in has ended');
          }
        },
      });
    } catch (error) {
      if (mark.isGone) {
        return 'gone';
      }

      if (!(error instanceof GrantFailureError)) {
        throw error;
      }

      if (error.trouble === 'denied' && error.canClear) {
        if (mark.isWritten) {
          await context.write((tx) => store.writeSent(tx.wired, found.signIn, false));
        }

        return 'not-sent';
      }

      return error.trouble === 'refused' ? 'provider-refused' : 'provider-unreachable';
    }
  };

  const refuse = async (found: FoundSignIn, reason: SignInFailure): Promise<FinishedSignIn> => {
    const isEnded = await endFailed(found.signIn, found.holder, reason);

    return { kind: 'refused', reason: isEnded ? reason : 'not-found' };
  };

  const trade = async (
    found: FoundSignIn,
    sessionID: string,
    code: string,
  ): Promise<FinishedSignIn> => {
    const reply = await sendCode(found, code);

    if (reply === 'gone') {
      return { kind: 'refused', reason: 'not-found' };
    }

    if (reply === 'not-sent') {
      return { kind: 'refused', reason: 'try-again' };
    }

    if (typeof reply === 'string') {
      return refuse(found, reply);
    }

    addTokens(plan.scrub, reply.body);

    const answer = parseTokenAnswer(reply, found.pending, plan.getContext().clock.now());
    const account = toKeptSignIn(found.pending, answer.account?.subject ?? null).account;

    if (answer.kind === 'refused') {
      const refused = await refuse(found, answer.reason);

      if (answer.token !== null) {
        await revokeUnkept(found, answer.token, account);
      }

      return refused;
    }

    const saved = await writeToken(found, sessionID, answer);

    if (saved.kind === 'kept') {
      return { kind: 'finished', to: found.pending.returnTo };
    }

    const refused: FinishedSignIn =
      saved.kind === 'gone'
        ? { kind: 'refused', reason: 'not-found' }
        : await refuse(found, saved.reason);

    await revokeUnkept(found, answer.refreshToken, account);

    return refused;
  };

  return { trade, refuse, endFailed };
}
