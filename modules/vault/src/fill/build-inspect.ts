import type { StagedFile } from '@heynixie/files';
import { done } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_VAULT, READS_VAULT } from '../constants.ts';
import { refuseVault, vaultRefusal } from '../entry/vault-refusal.ts';
import { writePageKept } from '../page/write-page-kept.ts';
import type { FillPlan, PageView, VaultKit } from '../types.ts';
import { buildFillInputs } from './build-fill-inputs.ts';
import { listResultSources } from './fill-result.ts';

const GONE = refuseVault(
  'page-changed',
  'No view of a web page has that ID now. Read the page again, and ask again with the new view.',
);

const PASSWORD_ROLES = new Set(['username', 'password', 'new-password', 'one-time-code']);

const seenField = z.object({
  control: z.string(),

  // what it would take, or null
  role: z.string().nullable(),
  origin: z.string(),

  // 0 in the page, and 1 in a frame directly in it
  depth: z.int(),
  skipped: z.string().nullable(),
});

export function buildInspect<View extends PageView>(kit: VaultKit, plan: FillPlan<View>) {
  return kit.operation({
    description: [
      'Shows what a sign-in would look at on a page: each field, the frame it is in, what it would take, and why it takes nothing.',
      'It types nothing and reads no password.',
      'Use it when vault_sign_in finds no field to fill, to see why.',
      "savedPageID names the copy of the page, which you can't open.",
    ].join(' '),
    input: buildFillInputs(plan.browser.viewType).inspect,
    output: z.object({
      origin: z.string(),
      fields: z.array(seenField).readonly(),
      savedPageID: z.string().exactOptional(),
    }),
    refusal: vaultRefusal,
    describeRefusal: (refusal) => refusal.message,
    sources: listResultSources,
    impact: (input) => (input.savePage === true ? CHANGES_VAULT : READS_VAULT),
    describe: () => ({ sentence: 'Look at the fields of a page', fields: [] }),
    check: async (input, tx) => {
      const view = await plan.browser.readView(tx.wired, input.viewID);

      return view === null ? GONE : undefined;
    },
    prepare: async (input, context): Promise<StagedFile | null> => {
      if (input.savePage !== true) {
        return null;
      }

      const view = await context.read((tx) => plan.browser.readView(tx.wired, input.viewID));

      if (view === null) {
        return null;
      }

      const bytes = await plan.browser.readPageCopy(view, context.signal);

      return plan.files.stage({ name: 'page.html', mediaType: 'text/html', bytes });
    },
    apply: async (tx, input, staged) => {
      const view = await plan.browser.readView(tx.wired, input.viewID);

      if (view === null) {
        return GONE;
      }

      const fields = view.fields.map((field) => {
        const isPassword = field.role !== null && PASSWORD_ROLES.has(field.role);
        const isAsked = isPassword === (input.kind === 'password');

        return {
          control: field.control,
          role: isAsked ? field.role : null,
          origin: field.origin,
          depth: field.depth,
          skipped: isAsked || field.role === null ? field.skipped : `it takes a ${field.role}`,
        };
      });

      const savedPageID =
        staged === null
          ? null
          : await writePageKept(tx, plan.files, {
              staged,
              entry: null,
              fields: fields.map((field) => ({
                control: field.control,
                role: field.role,
                isFilled: false,
                skipped: field.skipped,
              })),
            });

      return done({
        origin: view.origin,
        fields,
        ...(savedPageID === null ? {} : { savedPageID }),
      });
    },
  });
}
