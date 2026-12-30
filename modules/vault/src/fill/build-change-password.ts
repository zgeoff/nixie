import { done } from '@heynixie/kernel';
import type { Effect } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { z } from 'zod';
import { buildEntryUses } from '../entry/build-entry-uses.ts';
import { buildPasswordSites } from '../entry/build-password-sites.ts';
import { readIsLocked } from '../entry/read-is-locked.ts';
import { refuseVault, vaultRefusal } from '../entry/vault-refusal.ts';
import type { Refused } from '../entry/vault-refusal.ts';
import { writeEntryChange } from '../entry/write-entry-change.ts';
import { readEntry } from '../state/read-entry.ts';
import { readGroupName } from '../state/read-group-name.ts';
import type { FillPlan, PageView, VaultKit, VaultReadTx } from '../types.ts';
import { buildFillFields } from './build-fill-fields.ts';
import { buildFillImpact } from './build-fill-impact.ts';
import type { FillInputs } from './build-fill-inputs.ts';
import { buildFillSend } from './build-fill-send.ts';
import { buildFillResult, fillResult, listResultSources } from './fill-result.ts';
import { findBadRules } from './find-bad-rules.ts';
import { isUnsent } from './is-unsent.ts';
import { readFillTarget } from './read-fill-target.ts';
import type { FillTarget } from './read-fill-target.ts';
import { requireTarget } from './require-target.ts';
import type { FillAttempt } from './run-fill-attempt.ts';
import { writeChangeEnd } from './write-change-end.ts';
import type { ChangeEnd } from './write-change-end.ts';
import { writeFailedPage } from './write-failed-page.ts';

const PURPOSE = { purpose: 'change-password' } as const;

const UNSURE =
  'nixie can’t tell whether the site changed the password, so the vault keeps both the old one and the new one. Read the page. If it says that the password changed, sign in with vault_sign_in, which finds out which one works. If it says that the site refused the new one, use vault_change_password again on the right page.';

// Makes the new password before anything is typed. Once it was typed, the next sign-in settles which of
// the two stays, because an erased password is gone for good.
export function buildChangePassword<View extends PageView>(kit: VaultKit, plan: FillPlan<View>) {
  return kit.operation({
    description: [
      "Changes the password of one of the accounts in the vault, on the site's page for that or on the page that a reset mail opens.",
      'nixie makes the new password, types it with the current one where the page asks for that, and submits the form in one step, so you never see either.',
      'changed means that the page moved on and asks for no password, and nixie uses the new one from now on.',
      'next-step means that the page moved on and still asks for a password, and stayed means that it did not move on.',
      'After either one, nixie can’t tell whether the site took the new password, so the vault keeps both, and message says what to do.',
      'The page has to be on one of the sites of the account.',
    ].join(' '),
    input: plan.inputs.changePassword,
    output: fillResult.change,
    refusal: vaultRefusal,
    describeRefusal: (refusal) => refusal.message,
    effects: ['vault.change-password', 'vault.change-yours', 'vault.open-locked'],

    // The entry is among what the action uses, which the offered rule holds by its short ID.
    pins: { viewID: 'any', submit: 'any', entryID: 'any' },
    content: [],
    sources: listResultSources,
    check: async (input, tx) => {
      const target = await readChangeTarget(plan, tx, input);

      return target.kind === 'refused' ? target : undefined;
    },
    impact: async (input, tx) => {
      const target = await readFillTarget(plan.browser, tx, { ...input, ...PURPOSE });

      if (target.kind === 'refused') {
        return buildFillImpact(null, [], ['vault.change-password']);
      }

      const isLocked = await readIsLocked(tx, plan.secrets, target.entry);

      const effects: readonly Effect[] = [
        'vault.change-password',
        ...(target.entry.isAssistantOwned ? [] : ['vault.change-yours' as const]),
        ...(isLocked ? ['vault.open-locked' as const] : []),
      ];

      return buildFillImpact(
        target.view,
        buildEntryUses(target.entry),
        effects,
        target.submitOrigin,
      );
    },
    describe: async (input, tx) => {
      const found = await readFillTarget(plan.browser, tx, { ...input, ...PURPOSE });

      const target = requireTarget(found);

      return {
        sentence: `Change a password on ${target.view.host}`,
        fields: buildFillFields({
          view: target.view,
          words: target.words,
          groupName: await readGroupName(tx, target.entry.groupID),
          submit: input.submit,
          submitOrigin: target.submitOrigin,
        }),
        approveLabel: 'Change the password',
        basis: `${String(target.entry.version)} ${input.viewID}`,
      };
    },
    apply: async (tx, input) => {
      const target = await readChangeTarget(plan, tx, input);

      if (target.kind === 'refused') {
        return target;
      }

      const entry = target.entry;
      const [held] = entry.refs;

      invariant(held !== undefined, 'an entry holds its password');

      const isLocked = await readIsLocked(tx, plan.secrets, entry);

      const lockWith = isLocked ? held : undefined;

      const made = await plan.secrets.put(
        tx,
        {
          make: input.passwordRules ?? {},
          label: target.words.label,
          sites: buildPasswordSites(entry.sites),
          shortID: entry.shortID,
        },
        lockWith,
      );

      await writeEntryChange(tx, entry, { nextRef: made.ref });

      return tx.send({
        purpose: 'change-password',
        viewID: input.viewID,
        submit: input.submit,
        entryID: entry.entryID,
        version: entry.version,
        desktop: target.view.desktop,
      });
    },
    send: {
      ...buildFillSend(plan),
      record: async (tx, intent, outcome) => {
        const sent = outcome.kind === 'done' ? outcome.sent : null;
        const isTaken = sent?.kind === 'pressed' && sent.hasMoved && !sent.hasPasswordField;

        const entry = await readEntry(tx, intent.entryID);

        const isSame = entry !== null && entry.version === intent.version;

        if (entry !== null) {
          const known: ChangeEnd = isTaken && isSame ? 'taken' : 'unsure';
          const end: ChangeEnd = isUnsent(outcome) ? 'unsent' : known;

          await writeChangeEnd(tx, plan, entry, end);
        }

        const recordSent = async (attempt: FillAttempt) => {
          await writeFailedPage(tx, plan.files, attempt.page);

          if (isUnsent(outcome) && attempt.kind !== 'pressed') {
            return attempt.refusal;
          }

          if (entry === null) {
            return refuseVault(
              'unknown-entry',
              'That account was forgotten in the vault while its password was being changed, so the vault keeps no password for it. Reset the password through the site.',
            );
          }

          if (attempt.kind !== 'pressed') {
            return refuseVault(
              attempt.refusal.refusal.kind,
              `${attempt.refusal.refusal.message} ${UNSURE}`,
            );
          }

          if (isTaken && !isSame) {
            return refuseVault(
              'entry-changed',
              'That account changed in the vault while the site took a new password, so the vault keeps the new one beside what it holds now. Sign in with vault_sign_in to find out which one works.',
            );
          }

          if (isTaken) {
            return done({ status: 'changed' as const, ...buildFillResult(attempt, null) });
          }

          return done({
            status: attempt.hasMoved ? ('next-step' as const) : ('stayed' as const),
            ...buildFillResult(attempt, UNSURE),
          });
        };

        return sent === null ? undefined : recordSent(sent);
      },
    },
  });
}

type ChangeInput = z.infer<FillInputs['changePassword']>;

async function readChangeTarget<View extends PageView>(
  plan: Pick<FillPlan<View>, 'browser'>,
  tx: VaultReadTx,
  input: ChangeInput,
): Promise<Refused | FillTarget<View>> {
  const badRules = findBadRules(input.passwordRules);

  if (badRules !== null) {
    return badRules;
  }

  const target = await readFillTarget(plan.browser, tx, { ...input, ...PURPOSE });

  return target.kind === 'found' && target.entry.nextRef !== null
    ? refuseVault(
        'entry-changed',
        `Another change of the password of “${target.words.label}” is under way. Wait for its result.`,
      )
    : target;
}
