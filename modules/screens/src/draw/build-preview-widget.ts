import { done, invalid, refuse } from '@heynixie/kernel';
import type { PrepareContext } from '@heynixie/kernel';
import { buildValueProblems } from '@heynixie/screen-page';
import type { Scene } from '@heynixie/screen-page';
import { z } from 'zod';
import { REVISION_IMPACT, WIDGET_LIMITS } from '../constants.ts';
import type { ScreensKit } from '../define-screens-kit.ts';
import { inputsField } from '../instances/inputs-field.ts';
import { refusals } from '../operations/constants.ts';
import { describeScreensRefusal } from '../operations/describe-screens-refusal.ts';
import { buildFramePath } from '../serve/build-frame-path.ts';
import { readInstanceRows } from '../state/read-instance-rows.ts';
import type { ScreensParts, ScreensRead, ScreensScope } from '../types.ts';
import { DEFAULT_ENTRY } from '../widgets/constants.ts';
import { findTargetIssue } from '../widgets/find-target-issue.ts';
import { readRevision } from '../widgets/read-revision.ts';
import type { Revision } from '../widgets/read-revision.ts';
import { readWidgetProblems } from '../widgets/read-widget-problems.ts';
import { targetInput } from '../widgets/target-input.ts';
import { toTargetSubject } from '../widgets/to-target-subject.ts';
import { previewOutput } from './constants.ts';
import { readPageFiles } from './read-page-files.ts';
import { readWidgetCopies } from './read-widget-copies.ts';
import { stagePreview } from './stage-preview.ts';
import type { StagedPreview } from './stage-preview.ts';
import { writePreview } from './write-preview.ts';

const side = z.int().min(1).max(3840);

const input = z.strictObject({
  ...targetInput,
  revision: z
    .int()
    .min(1)
    .describe('A revision of the widget. The newest when left out.')
    .optional(),
  inputs: inputsField
    .describe('Inputs to try the widget with, such as { "port": "North" }.')
    .optional(),
  width: side.describe('In pixels. 1280 when left out.').optional(),
  height: side.describe('In pixels. 720 when left out.').optional(),
  theme: z.enum(['light', 'dark']).describe('light when left out.').optional(),
});

type Given = z.infer<typeof input>;

const refusalSchema = z.discriminatedUnion('kind', [refusals.missing, refusals.inputsDoNotFit]);

export function buildPreviewWidget(kit: ScreensKit, parts: ScreensParts) {
  const readStep = async (tx: ScreensRead, given: Given) => {
    const [instance] =
      given.instanceID === undefined
        ? []
        : await readInstanceRows(tx, { instanceIDs: [given.instanceID] });

    const widgetID = instance?.widgetID ?? given.widgetID ?? '';

    const revision = await readRevision(tx, parts.versions, widgetID, given.revision);

    if (revision === null) {
      return refuse({ kind: 'missing' });
    }

    const inputs = instance?.inputs ?? given.inputs ?? {};
    const problems = buildValueProblems(revision.body.manifest.inputs ?? {}, inputs, 'inputs');

    return problems.length === 0
      ? ({ kind: 'ready', revision, inputs } as const)
      : refuse({
          kind: 'inputs-do-not-fit',
          instances: [{ name: instance?.name ?? revision.body.name, problems: [...problems] }],
        });
  };

  return kit.operation({
    description:
      'Draws a picture of one widget, published or not, and returns it as a file with everything that is wrong with the page. Give a widgetID with inputs to try, or an instanceID to use its own. Use it before screens_publish_widget. To see a whole screen, use screens_preview. It fetches nothing, so nixie.data answers with an error in it.',
    input,
    content: ['inputs'],
    output: previewOutput,
    refusal: refusalSchema,
    describeRefusal: describeScreensRefusal,
    check: async (given, tx) => {
      const issue = findTargetIssue(given);

      if (issue !== undefined) {
        return issue;
      }

      if (given.instanceID !== undefined && given.inputs !== undefined) {
        return invalid(['inputs'], 'an instance is drawn with its own inputs');
      }

      if (Buffer.byteLength(JSON.stringify(given.inputs ?? {})) > WIDGET_LIMITS.inputBytes) {
        return invalid(['inputs'], 'the inputs are larger than 16 KiB');
      }

      const step = await readStep(tx, given);

      return step.kind === 'refused' ? step : undefined;
    },
    impact: (given) => ({ ...REVISION_IMPACT, uses: [toTargetSubject(given)] }),
    describe: () => ({ sentence: 'Draw a picture of a widget', fields: [] }),
    prepare: async (given, context) => {
      const step = await context.read((tx) => readStep(tx, given));

      return step.kind === 'ready' ? stageWidget(parts, context, given, step) : null;
    },
    apply: async (tx, given, preview) => {
      const step = await readStep(tx, given);

      if (step.kind === 'refused') {
        return step;
      }

      if (preview === null) {
        return refuse({ kind: 'missing' });
      }

      const written = await writePreview(tx, parts, preview);

      return done(written);
    },
  });
}

interface WidgetToDraw {
  readonly revision: Revision;
  readonly inputs: Readonly<Record<string, z.core.util.JSONType>>;
}

const FOLDER = 'widget';

async function stageWidget(
  parts: ScreensParts,
  context: PrepareContext<ScreensScope>,
  given: Given,
  widget: WidgetToDraw,
): Promise<StagedPreview> {
  const revision = widget.revision;
  const manifest = revision.body.manifest;

  const nowMs = await context.read((tx) => Promise.resolve(tx.nowMs));
  const problems = await readWidgetProblems(context, parts, revision.body);

  const files = await readPageFiles(
    { screens: parts, read: context.read },
    { ...revision, readInputs: () => Promise.resolve(widget.inputs) },
    FOLDER,
  );

  const size = {
    width: given.width ?? 1280,
    height: given.height ?? 720,
    pixelRatio: 1,
    theme: given.theme ?? 'light',
    zone: 'UTC',
  };

  const scene: Scene = {
    screenID: FOLDER,
    name: revision.body.name,
    isOn: true,
    show: null,
    idle: [],
    layout: {
      columns: ['1fr'],
      rows: ['1fr'],
      regions: [
        {
          region: FOLDER,
          column: 1,
          row: 1,
          columnSpan: 1,
          rowSpan: 1,
          background: null,
          page: {
            shownID: FOLDER,
            instanceID: FOLDER,
            widgetID: revision.widgetID,
            name: revision.body.name,
            revision: revision.revision,
            path: buildFramePath(FOLDER, manifest.entry ?? DEFAULT_ENTRY),
            inputs: { ...widget.inputs },
            inputKey: FOLDER,
            events: manifest.events ?? null,
            sources: (manifest.sources ?? []).map((source) => source.url),
          },
        },
      ],
    },
  };

  return stagePreview(context, parts, {
    name: revision.body.name,
    scene,
    files,
    size,
    errors: problems.map((message) => ({ region: null, atMs: nowMs, message })),
    openRegions: new Set(),
    nowMs,
    copies: await context.read((tx) =>
      readWidgetCopies(tx, { files: parts.files, library: parts.options.library }, revision),
    ),
    library: null,
  });
}
