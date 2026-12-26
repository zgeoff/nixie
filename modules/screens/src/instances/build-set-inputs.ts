import { done, invalid, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGE_IMPACT, INSTANCE_TYPE, WIDGET_LIMITS } from '../constants.ts';
import type { ScreensKit } from '../define-screens-kit.ts';
import { instanceIDField, refusals } from '../operations/constants.ts';
import { describeScreensRefusal } from '../operations/describe-screens-refusal.ts';
import { readInstanceRows } from '../state/read-instance-rows.ts';
import type { ScreensParts, ScreensRead } from '../types.ts';
import { nameInput } from '../widgets/change-input.ts';
import { readPublished } from '../widgets/read-published.ts';
import { inputsField } from './inputs-field.ts';
import { readInstanceRefusal } from './read-instance-refusal.ts';
import { readOpenViews } from './read-open-views.ts';
import { writeInstance } from './write-instance.ts';

const input = z.strictObject({
  instanceID: instanceIDField,
  name: nameInput.describe('A new name for it. Left out, the name stays.').optional(),
  merge: inputsField
    .describe(
      'The inputs to change, such as {"city": "Hobart"}. Each one replaces the whole old value, what is nested in it too. The others stay.',
    )
    .optional(),
  replace: inputsField.describe('All of its inputs, in place of merge.').optional(),
});

type Input = z.infer<typeof input>;

const count = z.int().nonnegative();
const outputSchema = z.object({ mounted: count, listening: count });

const refusalSchema = z.discriminatedUnion('kind', [
  refusals.noInstance,
  refusals.retired,
  refusals.nameTaken,
  refusals.inputsDoNotFit,
]);

export function buildSetInputs(kit: ScreensKit, parts: ScreensParts) {
  const readStep = async (tx: ScreensRead, given: Input) => {
    const [instance] = await readInstanceRows(tx, { instanceIDs: [given.instanceID] });

    if (instance === undefined) {
      return refuse({ kind: 'no-instance' });
    }

    if (instance.isRetired) {
      return refuse({ kind: 'retired' });
    }

    const published = await readPublished(tx, parts.versions, instance.widgetID);

    if (published.kind === 'refused') {
      return refuse({ kind: 'retired' });
    }

    const write = {
      instanceID: instance.instanceID,
      widgetID: instance.widgetID,
      name: given.name ?? instance.name,
      inputs: given.replace ?? { ...instance.inputs, ...given.merge },
    };

    const refusal = await readInstanceRefusal(tx, published.body.manifest, write);

    return refusal === null ? ({ kind: 'ready', write } as const) : refuse(refusal);
  };

  return kit.operation({
    description:
      "Changes the inputs or the name of one instance, on every screen that shows it, at once. It returns how many open pages have it as mounted, and how many of them handle a change of inputs as listening. A page that doesn't handle one goes on showing the old inputs until it loads again. To change what the page itself does, use screens_edit_widget. To send it something that is not kept, use screens_send_to_page. Neither count confirms that a page took the change in.",
    input,
    content: ['name', 'merge', 'replace'],
    output: outputSchema,
    refusal: refusalSchema,
    describeRefusal: describeScreensRefusal,
    check: async (given, tx) => {
      const issue = findInputIssue(given);

      if (issue !== null) {
        return invalid([], issue);
      }

      const step = await readStep(tx, given);

      return step.kind === 'refused' ? step : undefined;
    },
    impact: (given) => ({
      ...CHANGE_IMPACT,
      uses: [{ type: INSTANCE_TYPE, id: given.instanceID }],
    }),
    describe: (given) => ({
      sentence: 'Change the inputs of a widget on a screen',
      fields: [
        ...(given.name === undefined ? [] : [{ label: 'Name', value: given.name }]),
        { label: 'Inputs', value: JSON.stringify(given.replace ?? given.merge ?? {}) },
      ],
    }),
    apply: async (tx, given) => {
      const step = await readStep(tx, given);

      if (step.kind === 'refused') {
        return step;
      }

      await writeInstance(tx, step.write);

      const views = await readOpenViews(tx, parts, given.instanceID);

      return done({
        mounted: views.length,
        listening: views.filter((view) => view.handlers.includes('onInputsChanged')).length,
      });
    },
  });
}

function findInputIssue(given: Input): string | null {
  if (given.merge !== undefined && given.replace !== undefined) {
    return 'give merge or replace, and not both';
  }

  if (given.merge === undefined && given.replace === undefined && given.name === undefined) {
    return 'give merge, replace or name';
  }

  const inputs = JSON.stringify(given.replace ?? given.merge ?? {});

  return Buffer.byteLength(inputs) > WIDGET_LIMITS.inputBytes
    ? 'the inputs are larger than 16 KiB'
    : null;
}
