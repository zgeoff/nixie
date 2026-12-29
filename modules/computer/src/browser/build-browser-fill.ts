import { z } from 'zod';
import { refuseAct } from '../act/refuse-act.ts';
import { buildPageOperation } from '../page/build-page-operation.ts';
import type { ActPlan } from '../page/build-page-operation.ts';
import type { ComputerOptions } from '../types.ts';
import { PAGE_NOTE, browserInput } from './browser-input.ts';
import {
  checkPageTarget,
  describeTarget,
  readControlAsk,
  requirePageTarget,
} from './require-page-target.ts';

const input = z.strictObject({
  viewID: browserInput.viewID,
  control: browserInput.control,
  value: z
    .string()
    .describe('What replaces the text in the control, such as "Brighton", or "" to clear it.'),
  submit: z
    .boolean()
    .optional()
    .describe(
      'true presses Enter in the control after, which sends its form. Leave it out to only fill it.',
    ),
});

const DESCRIPTION =
  'Types a value into one control of a page in your browser and returns the page that follows. Use it for a search box or a password box when {{ owner.name }} gave you the password in chat. To sign in with a stored password, use vault_sign_in. It refuses a value that holds a secret that nixie keeps.';

export type FillPlan = ActPlan & Pick<ComputerOptions, 'scanText'>;

export function buildBrowserFill(plan: FillPlan) {
  return buildPageOperation(plan, {
    description: `${DESCRIPTION}${PAGE_NOTE}`,
    input,
    effects: ['computer.fetch', 'computer.send'],
    pins: { viewID: 'any' },
    content: ['value'],
    opens: 'last',
    whileHeld: 'waits',
    check: async (asked, tx) => {
      const fault = await checkPageTarget(tx, asked);

      if (fault !== undefined) {
        return fault;
      }

      return plan.scanText(asked.value, {}) === null
        ? undefined
        : refuseAct('holds-secret', 'The value holds a secret that nixie keeps.');
    },
    reach: async (asked, tx) => {
      const target = await requirePageTarget(tx, asked);

      return {
        hosts: target.hosts,
        changesData: true,
        effects: ['computer.fetch', 'computer.send'],
      };
    },
    describe: async (asked, tx) => {
      const target = await requirePageTarget(tx, asked);

      const act = asked.submit === true ? 'Fill in a field and submit the form' : 'Fill in a field';
      const [site] = target.hosts;

      return {
        sentence: site === undefined ? `${act}.` : `${act} on ${site}.`,
        fields: [
          {
            label: 'Text',
            value: asked.value,
            edit: { path: ['value'], kind: 'text' as const },
          },
          describeTarget(target),
        ],
        approveLabel: 'Allow once',
      };
    },
    readAsk: (context, asked) =>
      readControlAsk(plan, context, asked, (on, withPicture) => ({
        kind: 'fill',
        ...on,
        value: asked.value,
        isSubmitted: asked.submit === true,
        withPicture,
      })),
  });
}
