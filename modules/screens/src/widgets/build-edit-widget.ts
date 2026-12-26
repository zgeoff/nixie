import type { DescriptionField } from '@heynixie/kernel';
import { done, invalid, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import { REVISION_IMPACT, WIDGET_TYPE } from '../constants.ts';
import type { ScreensKit } from '../define-screens-kit.ts';
import { widgetIDField } from '../operations/constants.ts';
import { describeScreensRefusal } from '../operations/describe-screens-refusal.ts';
import { stageEdit } from '../project/stage-edit.ts';
import { writeEdit } from '../project/write-edit.ts';
import type { ScreensParts } from '../types.ts';
import { changeInput } from './change-input.ts';
import { editRefusal } from './edit-refusal.ts';
import { readRevision } from './read-revision.ts';
import { toEditParts } from './to-edit-parts.ts';

const input = z.strictObject({
  widgetID: widgetIDField,
  revision: z.int().min(1).describe('Its newest revision, from screens_read_widget.'),
  changes: z
    .array(changeInput)
    .min(1)
    .max(128)
    .describe('The changes, each to the result of the one before it. All of them apply, or none.'),
});

const outputSchema = z.object({ revision: z.int() });

export function buildEditWidget(kit: ScreensKit, parts: ScreensParts) {
  return kit.operation({
    description:
      'Changes parts of a widget, and returns the new revision. Use it to replace a passage of a file, or to add, move or remove one. To replace every file, use screens_write_widget. Screens keep the published revision until you publish the new one with screens_publish_widget.',
    input,
    content: ['changes'],
    output: outputSchema,
    refusal: editRefusal,
    describeRefusal: describeScreensRefusal,
    check: async (given, tx) => {
      const both = given.changes.findIndex(
        (change) =>
          'put' in change && (change.put.text === undefined) === (change.put.fileID === undefined),
      );

      if (both !== -1) {
        return invalid(['changes', both, 'put'], 'give text or fileID, and not both');
      }

      const newest = await readRevision(tx, parts.versions, given.widgetID);

      if (newest === null) {
        return refuse({ kind: 'missing' });
      }

      return newest.revision === given.revision
        ? undefined
        : refuse({ kind: 'stale', revision: newest.revision });
    },
    impact: (given) => ({
      ...REVISION_IMPACT,
      uses: [{ type: WIDGET_TYPE, id: given.widgetID }],
    }),
    describe: async (given, tx) => {
      const newest = await readRevision(tx, parts.versions, given.widgetID);

      return {
        sentence: `Change the widget ${newest?.body.name ?? ''}`,
        fields: given.changes.map((change) => describeChange(change)),
      };
    },
    prepare: (given, context) =>
      stageEdit(context, parts, {
        widget: { widgetID: given.widgetID, base: given.revision },
        from: given.revision,
        changes: given.changes,
      }),
    apply: async (tx, _given, staged) => {
      if (staged.kind === 'refused') {
        return refuse(staged.refusal);
      }

      const written = await writeEdit(tx, toEditParts(parts), staged);

      return written.kind === 'refused'
        ? refuse(written.refusal)
        : done({ revision: written.revision });
    },
  });
}

function describeChange(change: z.infer<typeof changeInput>): DescriptionField {
  if ('put' in change) {
    return { label: `Write ${change.put.path}`, value: change.put.text ?? '' };
  }

  if ('replace' in change) {
    return { label: `Change ${change.replace.path}`, value: change.replace.replace };
  }

  if ('move' in change) {
    return { label: `Move ${change.move.path}`, value: change.move.to };
  }

  if ('remove' in change) {
    return { label: 'Remove', value: change.remove.path };
  }

  return 'name' in change
    ? { label: 'Name', value: change.name }
    : { label: 'Settings', value: JSON.stringify(change.manifest) };
}
