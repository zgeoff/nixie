import { done } from '@heynixie/kernel';
import type { SubjectRef } from '@heynixie/kernel';
import type { z } from 'zod';
import { ENTRY_SUBJECT_TYPE, FIRST_GROUP_NAME, GROUP_SUBJECT_TYPE } from '../constants.ts';
import { buildPasswordSites } from '../entry/build-password-sites.ts';
import { refuseVault, vaultRefusal } from '../entry/vault-refusal.ts';
import type { Refused } from '../entry/vault-refusal.ts';
import { writeEntryEnd } from '../entry/write-entry-end.ts';
import { writeEntryReady } from '../entry/write-entry-ready.ts';
import { writeNewEntry } from '../entry/write-new-entry.ts';
import { writeFirstGroup } from '../group/write-first-group.ts';
import { readEntry } from '../state/read-entry.ts';
import { readGroups } from '../state/read-groups.ts';
import type { FillPlan, PageView, VaultKit, VaultReadTx } from '../types.ts';
import { buildFillFields } from './build-fill-fields.ts';
import { buildFillImpact } from './build-fill-impact.ts';
import type { FillInputs } from './build-fill-inputs.ts';
import { buildFillSend } from './build-fill-send.ts';
import {
  buildFillResult,
  fillResult,
  hasLeftForm,
  listResultSources,
  pickSignInStatus,
} from './fill-result.ts';
import { findBadRules } from './find-bad-rules.ts';
import { isUnsent } from './is-unsent.ts';
import { readPageTarget } from './read-fill-target.ts';
import type { FillPageTarget } from './read-fill-target.ts';
import { requireTarget } from './require-target.ts';
import type { FillAttempt } from './run-fill-attempt.ts';
import { writeFailedPage } from './write-failed-page.ts';

// Keeps the password before anything is typed. The entry goes again when nothing was.
export function buildSignUp<View extends PageView>(kit: VaultKit, plan: FillPlan<View>) {
  return kit.operation({
    description: [
      "Signs you up for an account of your own on a page that shows a site's sign-up form.",
      'nixie makes the password, keeps it in the vault, types it with the username and submits the form in one step, so you never see it.',
      'Fill any other field, such as a name, first, and read the page again after that.',
      'signed-in and next-step both mean that the page moved on or no longer asks for a password, and the account is ready, even when the page asks for a code.',
      'stayed means that the page did not move and still asks for a password, so the account stays pending until its first sign-in, and message says what to do.',
    ].join(' '),
    input: plan.inputs.signUp,
    output: fillResult.signUp,
    refusal: vaultRefusal,
    describeRefusal: (refusal) => refusal.message,
    effects: ['vault.sign-up'],
    pins: { viewID: 'any', submit: 'any' },
    content: ['label', 'username'],
    sources: listResultSources,
    check: async (input, tx) => {
      const target = await readSignUpTarget(plan, tx, input);

      return target.kind === 'refused' ? target : undefined;
    },
    impact: async (input, tx) => {
      const target = await readSignUpTarget(plan, tx, input);

      if (target.kind === 'refused') {
        return buildFillImpact(null, [], ['vault.sign-up']);
      }

      const uses: readonly SubjectRef[] =
        target.groupID === null ? [] : [{ type: GROUP_SUBJECT_TYPE, id: target.groupID }];

      return buildFillImpact(target.view, uses, ['vault.sign-up']);
    },
    describe: async (input, tx) => {
      const found = await readSignUpTarget(plan, tx, input);

      const target = requireTarget(found);

      return {
        sentence: `Sign up on ${target.view.host}`,
        fields: buildFillFields({
          view: target.view,
          words: input,
          groupName: target.groupName,
          submit: input.submit,
        }),
        approveLabel: 'Sign up',
        basis: `${target.groupID ?? 'first'} ${input.viewID}`,
      };
    },
    apply: async (tx, input) => {
      const target = await readSignUpTarget(plan, tx, input);

      if (target.kind === 'refused') {
        return target;
      }

      const first = await writeFirstGroup(tx);

      const sites = [target.view.origin];

      const added = await writeNewEntry(tx, plan.secrets, {
        kind: 'password',
        label: input.label,
        username: input.username,
        sites,
        groupID: target.groupID ?? first.groupID,
        isAssistantOwned: true,
        isPending: true,
        values: [{ make: input.passwordRules ?? {}, sites: buildPasswordSites(sites) }],
      });

      await plan.timers.at(tx.wired, {
        key: added.entryID,
        dueAtMs: tx.nowMs + plan.pendingNoticeAfterMs,
        payload: {},
        subjects: [{ type: ENTRY_SUBJECT_TYPE, id: added.entryID }],
      });

      return tx.send({
        purpose: 'sign-up',
        viewID: input.viewID,
        submit: input.submit,
        entryID: added.entryID,
        version: 1,
        desktop: target.view.desktop,
      });
    },
    send: {
      ...buildFillSend(plan),
      record: async (tx, intent, outcome) => {
        const sent = outcome.kind === 'done' ? outcome.sent : null;

        const entry = await readEntry(tx, intent.entryID);

        // one that you changed meanwhile stays
        if (isUnsent(outcome) && entry?.version === intent.version) {
          await writeEntryEnd(tx, plan, entry, { old: 'dropped' });
        }

        const recordSent = async (attempt: FillAttempt) => {
          await writeFailedPage(tx, plan.files, attempt.page);

          if (attempt.kind !== 'pressed') {
            return isUnsent(outcome)
              ? attempt.refusal
              : refuseVault(
                  attempt.refusal.refusal.kind,
                  `${attempt.refusal.refusal.message} The account stays pending in the vault until its first sign-in.`,
                );
          }

          const isReady = hasLeftForm(attempt);
          const message = isReady ? null : buildStayedMessage(plan.ownerName);

          if (isReady && entry !== null) {
            await writeEntryReady(tx, plan, entry);
          }

          return done({
            status: pickSignInStatus(attempt),
            entryID: intent.entryID,
            isPending: !isReady,
            ...buildFillResult(attempt, message),
          });
        };

        return sent === null ? undefined : recordSent(sent);
      },
    },
  });
}

type SignUpInput = z.infer<FillInputs['signUp']>;

interface SignUpTarget<View extends PageView> extends FillPageTarget<View> {
  // Null in a vault that made none yet.
  readonly groupID: string | null;
  readonly groupName: string;
}

async function readSignUpTarget<View extends PageView>(
  plan: Pick<FillPlan<View>, 'browser'>,
  tx: VaultReadTx,
  input: SignUpInput,
): Promise<Refused | SignUpTarget<View>> {
  const badRules = findBadRules(input.passwordRules);

  if (badRules !== null) {
    return badRules;
  }

  const groups = await readGroups(tx);

  const group = groups.find((one) =>
    input.groupID === undefined ? one.isDefault : one.groupID === input.groupID,
  );

  if (group === undefined && input.groupID !== undefined) {
    return refuseVault('unknown-group', 'No group has that ID, so nothing was made.');
  }

  const target = await readPageTarget(plan.browser, tx, {
    purpose: 'sign-up',
    viewID: input.viewID,
    submit: input.submit,
    hasUsername: true,
  });

  return target.kind === 'refused'
    ? target
    : {
        ...target,
        groupID: group?.groupID ?? null,
        groupName: group?.name ?? FIRST_GROUP_NAME,
      };
}

function buildStayedMessage(ownerName: string): string {
  return [
    'The page stayed after the submit, so the site may not have made the account yet.',
    'The password is in the vault, as a pending account.',
    'Read the page. If the site asks for a code or an email check, finish that step on the page.',
    'Once the site takes the account, sign in with vault_sign_in on its sign-in page, which makes the account ready.',
    `If the site refused the sign-up, tell ${ownerName}, who can forget the pending account on the Vault page.`,
  ].join(' ');
}
