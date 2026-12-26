import { done, invalid, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import {
  INSTANCE_KINDS,
  INSTANCE_TYPE,
  REVISION_IMPACT,
  WIDGET_LIMITS,
  WIDGET_TYPE,
} from '../constants.ts';
import type { ScreensKit } from '../define-screens-kit.ts';
import { inputsField } from '../instances/inputs-field.ts';
import { readInstanceRefusal } from '../instances/read-instance-refusal.ts';
import { writeInstance } from '../instances/write-instance.ts';
import { refusals } from '../operations/constants.ts';
import { describeScreensRefusal } from '../operations/describe-screens-refusal.ts';
import { readInstanceRows } from '../state/read-instance-rows.ts';
import type { ScreensParts, ScreensWrite } from '../types.ts';
import { findTargetIssue } from './find-target-issue.ts';
import { readPublished } from './read-published.ts';
import { readRevision } from './read-revision.ts';
import { readWidgetNames } from './read-widget-names.ts';
import { targetInput } from './target-input.ts';
import { toTargetSubject } from './to-target-subject.ts';

const input = z.strictObject({
  ...targetInput,
  inputs: inputsField
    .describe('New inputs for an instance, when its old ones no longer fit the widget.')
    .optional(),
});

const outputSchema = z.null();

const refusalSchema = z.discriminatedUnion('kind', [
  refusals.missing,
  refusals.retired,
  refusals.nameTaken,
  refusals.inputsDoNotFit,
]);

export function buildRestore(kit: ScreensKit, parts: ScreensParts) {
  return kit.operation({
    description:
      'Brings back a retired widget, or one retired instance with its old inputs or new ones. Put the instance on a screen again with screens_place. For a saved layout, use screens_restore_layout, and for an older revision of a widget, screens_write_widget with from.',
    input,
    content: ['inputs'],
    output: outputSchema,
    refusal: refusalSchema,
    describeRefusal: describeScreensRefusal,
    check: (given) => {
      const issue = findTargetIssue(given);

      if (issue !== undefined || given.inputs === undefined) {
        return issue;
      }

      if (given.instanceID === undefined) {
        return invalid(['inputs'], 'only an instance has inputs');
      }

      return Buffer.byteLength(JSON.stringify(given.inputs)) > WIDGET_LIMITS.inputBytes
        ? invalid(['inputs'], 'the inputs are larger than 16 KiB')
        : undefined;
    },
    impact: (given) => ({ ...REVISION_IMPACT, uses: [toTargetSubject(given)] }),
    describe: (given) => ({
      sentence:
        given.instanceID === undefined
          ? 'Bring back a retired widget'
          : 'Bring back a retired instance of a widget',
      fields:
        given.inputs === undefined
          ? []
          : [{ label: 'Inputs', value: JSON.stringify(given.inputs) }],
    }),
    apply: async (tx, given) => {
      const refusal =
        given.widgetID === undefined
          ? await writeRestoredInstance(tx, parts, given)
          : await writeRestoredWidget(tx, parts, given.widgetID);

      return refusal === null ? done(null) : refuse(refusal);
    },
  });
}

type Input = z.infer<typeof input>;

async function writeRestoredInstance(tx: ScreensWrite, parts: ScreensParts, given: Input) {
  const [instance] = await readInstanceRows(tx, { instanceIDs: [given.instanceID ?? ''] });

  if (instance === undefined) {
    return { kind: 'missing' } as const;
  }

  const published = await readPublished(tx, parts.versions, instance.widgetID);

  if (published.kind === 'refused') {
    return { kind: 'retired' } as const;
  }

  const write = {
    instanceID: instance.instanceID,
    widgetID: instance.widgetID,
    name: instance.name,
    inputs: given.inputs ?? instance.inputs,
  };

  const refusal = await readInstanceRefusal(tx, published.body.manifest, write);

  if (refusal !== null) {
    return refusal;
  }

  if (given.inputs !== undefined) {
    await writeInstance(tx, write);
  }

  if (instance.isRetired) {
    await tx.append({
      kind: INSTANCE_KINDS.restored,
      subject: { type: INSTANCE_TYPE, id: instance.instanceID },
      clear: { widgetID: instance.widgetID },
    });
  }

  return null;
}

async function writeRestoredWidget(tx: ScreensWrite, parts: ScreensParts, widgetID: string) {
  const newest = await readRevision(tx, parts.versions, widgetID);

  if (newest === null) {
    return { kind: 'missing' } as const;
  }

  if (!newest.isRetired) {
    return null;
  }

  const names = await readWidgetNames(tx, parts.versions);

  const isTaken = names.some((widget) => widget.name === newest.body.name);

  if (isTaken) {
    return { kind: 'name-taken', name: newest.body.name } as const;
  }

  await parts.versions.restore(tx, { type: WIDGET_TYPE, id: widgetID }, newest.revision);

  return null;
}
