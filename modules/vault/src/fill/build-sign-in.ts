import { done } from '@heynixie/kernel';
import type { Effect } from '@heynixie/kernel';
import { buildEntryUses } from '../entry/build-entry-uses.ts';
import { readIsLocked } from '../entry/read-is-locked.ts';
import { vaultRefusal } from '../entry/vault-refusal.ts';
import { writeEntryReady } from '../entry/write-entry-ready.ts';
import { readEntry } from '../state/read-entry.ts';
import { readGroupName } from '../state/read-group-name.ts';
import type { FillPlan, PageView, VaultKit } from '../types.ts';
import { buildFillFields } from './build-fill-fields.ts';
import { buildFillImpact } from './build-fill-impact.ts';
import { buildFillSend } from './build-fill-send.ts';
import {
  buildFillResult,
  fillResult,
  hasLeftForm,
  listResultSources,
  pickSignInStatus,
} from './fill-result.ts';
import { readFillTarget } from './read-fill-target.ts';
import { readSignInAdvice } from './read-sign-in-advice.ts';
import { requireTarget } from './require-target.ts';
import type { FillAttempt } from './run-fill-attempt.ts';
import { writeFailedPage } from './write-failed-page.ts';
import { writeSignInEnd } from './write-sign-in-end.ts';

const PURPOSE = { purpose: 'sign-in' } as const;

export function buildSignIn<View extends PageView>(kit: VaultKit, plan: FillPlan<View>) {
  return kit.operation({
    description: [
      "Signs in to one of the accounts in the vault on a page that shows the site's sign-in form.",
      'You never see the password: the username and the password are typed and the form is submitted in one step.',
      'signed-in means that the page no longer asks for a password, even when it asks for a code.',
      'next-step means that the page moved on and asks for a password, as a sign-in in two steps does, so read the new page and sign in on it again, after what message says when there is one.',
      'stayed means that the page did not move on, and message says what to do.',
      'The page has to be on one of the sites of the account.',
    ].join(' '),
    input: plan.inputs.signIn,
    output: fillResult.signIn,
    refusal: vaultRefusal,
    describeRefusal: (refusal) => refusal.message,
    effects: ['vault.sign-in', 'vault.open-locked'],

    // The entry is among what the action uses, which the offered rule holds by its short ID.
    pins: { viewID: 'any', submit: 'any', entryID: 'any' },
    content: [],
    sources: listResultSources,
    check: async (input, tx) => {
      const target = await readFillTarget(plan.browser, tx, { ...input, ...PURPOSE });

      return target.kind === 'refused' ? target : undefined;
    },
    impact: async (input, tx) => {
      const target = await readFillTarget(plan.browser, tx, { ...input, ...PURPOSE });

      if (target.kind === 'refused') {
        return buildFillImpact(null, [], ['vault.sign-in']);
      }

      const isLocked = await readIsLocked(tx, plan.secrets, target.entry);

      const effects: readonly Effect[] = isLocked
        ? ['vault.sign-in', 'vault.open-locked']
        : ['vault.sign-in'];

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
        sentence: `Sign in on ${target.view.host}`,
        fields: buildFillFields({
          view: target.view,
          words: target.words,
          groupName: await readGroupName(tx, target.entry.groupID),
          submit: input.submit,
          submitOrigin: target.submitOrigin,
        }),
        approveLabel: 'Sign in',
        basis: `${String(target.entry.version)} ${input.viewID}`,
      };
    },
    apply: async (tx, input) => {
      const target = await readFillTarget(plan.browser, tx, { ...input, ...PURPOSE });

      return target.kind === 'refused'
        ? target
        : tx.send({
            ...input,
            ...PURPOSE,
            version: target.entry.version,
            desktop: target.view.desktop,
          });
    },
    send: {
      ...buildFillSend(plan),
      record: async (tx, intent, outcome) => {
        const entry = await readEntry(tx, intent.entryID);

        const recordSent = async (sent: FillAttempt) => {
          await writeFailedPage(tx, plan.files, sent.page);

          if (sent.kind !== 'pressed') {
            return sent.refusal;
          }

          // Read before the write, which may leave the entry with another password to type.
          const advice = await readSignInAdvice(tx, plan, entry, sent);

          // An entry that changed meanwhile may hold another password than the one that was typed.
          if (entry?.version === intent.version) {
            await writeSignInEnd(tx, plan, entry, sent);
          } else if (entry !== null && hasLeftForm(sent)) {
            await writeEntryReady(tx, plan, entry);
          }

          return done({ status: pickSignInStatus(sent), ...buildFillResult(sent, advice) });
        };

        const attempt = outcome.kind === 'done' ? outcome.sent : null;

        return attempt === null ? undefined : recordSent(attempt);
      },
    },
  });
}
