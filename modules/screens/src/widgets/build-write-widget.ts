import { done, field, invalid, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import { REVISION_IMPACT, WIDGET_LIMITS, WIDGET_TYPE } from '../constants.ts';
import type { ScreensKit } from '../define-screens-kit.ts';
import { widgetIDField } from '../operations/constants.ts';
import { describeScreensRefusal } from '../operations/describe-screens-refusal.ts';
import { stageEdit } from '../project/stage-edit.ts';
import type { ProjectChange } from '../project/types.ts';
import { writeEdit } from '../project/write-edit.ts';
import type { ScreensParts } from '../types.ts';
import { nameInput, putInput } from './change-input.ts';
import { widgetManifest } from './constants.ts';
import { editRefusal } from './edit-refusal.ts';
import { toEditParts } from './to-edit-parts.ts';

const revision = z.int().min(1);

const input = z.strictObject({
  widgetID: widgetIDField.describe('The widget to replace. Leave it out for a new one.').optional(),
  revision: revision
    .describe('Its newest revision, from screens_read_widget. Needed with widgetID.')
    .optional(),
  from: revision
    .describe('An older revision of it to bring back, which put then changes.')
    .optional(),
  name: nameInput.optional(),
  manifest: widgetManifest
    .optional()
    .describe(
      'What the page takes, sends and loads. Leave it out for a page that does none of it.',
    ),
  put: z
    .array(putInput)
    .max(WIDGET_LIMITS.files)
    .describe('Every file of the widget, each with text or fileID.')
    .optional(),
});

const outputSchema = z.object({ widgetID: field.id(WIDGET_TYPE), revision: z.int() });

export function buildWriteWidget(kit: ScreensKit, parts: ScreensParts) {
  return kit.operation({
    description:
      'Writes a widget, a small web page for a region of a screen, and returns its widgetID and revision. Use it for a new widget, or to replace every file of one. To change part of one, use screens_edit_widget. Nothing shows until you publish the revision with screens_publish_widget. A widget has up to 128 files and 8 MiB.',
    input,
    content: ['name', 'manifest', 'put'],
    output: outputSchema,
    refusal: editRefusal,
    describeRefusal: describeScreensRefusal,
    check: (given) => {
      if ((given.widgetID === undefined) !== (given.revision === undefined)) {
        return invalid([], 'give widgetID and revision together');
      }

      if (given.from !== undefined && given.widgetID === undefined) {
        return invalid(['from'], 'only a widget that is there has an older revision');
      }

      if (given.name === undefined && given.widgetID === undefined) {
        return invalid(['name'], 'a new widget needs a name');
      }

      const both = (given.put ?? []).findIndex(
        (file) => (file.text === undefined) === (file.fileID === undefined),
      );

      return both === -1 ? undefined : invalid(['put', both], 'give text or fileID, and not both');
    },
    impact: (given) => ({
      ...REVISION_IMPACT,
      uses: given.widgetID === undefined ? [] : [{ type: WIDGET_TYPE, id: given.widgetID }],
    }),
    describe: (given) => ({
      sentence:
        given.widgetID === undefined ? 'Write a widget for a screen' : 'Write a widget again',
      fields: [
        ...(given.name === undefined ? [] : [{ label: 'Name', value: given.name }]),
        ...(given.put ?? []).map((file) => ({ label: file.path, value: file.text ?? '' })),
      ],
    }),
    prepare: (given, context) => {
      const changes: ProjectChange[] = [
        ...(given.name === undefined ? [] : [{ name: given.name }]),
        ...(given.manifest === undefined ? [] : [{ manifest: given.manifest }]),
        ...(given.put ?? []).map((file) => ({ put: file })),
      ];

      return stageEdit(context, parts, {
        widget:
          given.widgetID === undefined || given.revision === undefined
            ? null
            : { widgetID: given.widgetID, base: given.revision },
        from: given.from ?? null,
        changes,
      });
    },
    apply: async (tx, _given, staged) => {
      if (staged.kind === 'refused') {
        return refuse(staged.refusal);
      }

      const written = await writeEdit(tx, toEditParts(parts), staged);

      return written.kind === 'refused'
        ? refuse(written.refusal)
        : done({
            widgetID: field.id(WIDGET_TYPE).parse(written.widget.id),
            revision: written.revision,
          });
    },
  });
}
