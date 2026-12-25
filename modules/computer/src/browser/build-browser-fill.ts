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
    .max(10_000)
    .describe('What replaces the text in the control, such as "Brighton", or "" to clear it.'),
  submit: z
    .boolean()
    .optional()
    .describe(
      'true presses Enter in the control after, which sends its form. Leave it out to only fill it.',
    ),
});

const DESCRIPTION =
  'Types a value into one control of a page in your browser, such as a search box, and can press Enter in it. It returns a view of the page that follows. A value that holds a secret is refused, and so is a control that takes a password.';

export type FillPlan = ActPlan & Pick<ComputerOptions, 'passwordFieldText' | 'scanText'>;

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

      const target = await requirePageTarget(tx, asked);

      if (target.control.takesPassword) {
        return refuseAct('password-field', plan.passwordFieldText);
      }

      return plan.scanText(asked.value, { shapes: true }) === null
        ? undefined
        : refuseAct('holds-secret', 'The value holds a secret, which the site would get.');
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
