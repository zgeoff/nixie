import { done, field, invalid, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGE_IMPACT, INSTANCE_TYPE, WIDGET_LIMITS, WIDGET_TYPE } from '../constants.ts';
import type { ScreensKit } from '../define-screens-kit.ts';
import { refusals, widgetIDField } from '../operations/constants.ts';
import { describeScreensRefusal } from '../operations/describe-screens-refusal.ts';
import type { ScreensParts } from '../types.ts';
import { nameInput } from '../widgets/change-input.ts';
import { readPublished } from '../widgets/read-published.ts';
import { inputsField } from './inputs-field.ts';
import { readInstanceRefusal } from './read-instance-refusal.ts';
import { writeInstance } from './write-instance.ts';

const input = z.strictObject({
  widgetID: widgetIDField,
  name: nameInput,
  inputs: inputsField.describe('Its inputs, such as { "port": "North" }, as the manifest asks.'),
});

const outputSchema = z.object({ instanceID: field.id(INSTANCE_TYPE) });

const refusalSchema = z.discriminatedUnion('kind', [
  refusals.missing,
  refusals.retired,
  refusals.notPublished,
  refusals.nameTaken,
  refusals.inputsDoNotFit,
]);

export function buildAddInstance(kit: ScreensKit, parts: ScreensParts) {
  return kit.operation({
    description:
      'Makes one instance of a published widget, with inputs of its own, and returns its instanceID. Use it to show the same widget for two things, such as two ports. Put it on a screen with screens_place.',
    input,
    content: ['name', 'inputs'],
    output: outputSchema,
    refusal: refusalSchema,
    describeRefusal: describeScreensRefusal,
    check: (given) =>
      Buffer.byteLength(JSON.stringify(given.inputs)) > WIDGET_LIMITS.inputBytes
        ? invalid(['inputs'], 'the inputs are larger than 16 KiB')
        : undefined,
    impact: (given) => ({ ...CHANGE_IMPACT, uses: [{ type: WIDGET_TYPE, id: given.widgetID }] }),
    describe: (given) => ({
      sentence: `Make an instance of a widget, called ${given.name}`,
      fields: [{ label: 'Inputs', value: JSON.stringify(given.inputs) }],
    }),
    apply: async (tx, given) => {
      const published = await readPublished(tx, parts.versions, given.widgetID);

      if (published.kind === 'refused') {
        return refuse(published.refusal);
      }

      const write = {
        instanceID: null,
        widgetID: given.widgetID,
        name: given.name,
        inputs: given.inputs,
      };

      const refusal = await readInstanceRefusal(tx, published.body.manifest, write);

      if (refusal !== null) {
        return refuse(refusal);
      }

      const instance = await writeInstance(tx, write);

      return done({ instanceID: field.id(INSTANCE_TYPE).parse(instance.id) });
    },
  });
}
