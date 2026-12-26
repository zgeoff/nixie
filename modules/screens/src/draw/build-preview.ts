import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import { done, field, refuse } from '@heynixie/kernel';
import type { PrepareContext, SubjectRef } from '@heynixie/kernel';
import type { ScenePage } from '@heynixie/screen-page';
import { z } from 'zod';
import { PAGE_MEMORY, REVISION_IMPACT, SCREEN_TYPE } from '../constants.ts';
import type { ScreensKit } from '../define-screens-kit.ts';
import { refusals, screenIDField } from '../operations/constants.ts';
import { describeScreensRefusal } from '../operations/describe-screens-refusal.ts';
import { readScreen } from '../operations/read-screen.ts';
import { readOriginals } from '../pictures/read-originals.ts';
import { readFileAnswer } from '../serve/read-file-answer.ts';
import { readScene } from '../serve/read-scene.ts';
import type { Ticket, TicketTarget } from '../serve/types.ts';
import { readInstanceInputs } from '../state/read-instance-inputs.ts';
import type { ScreensParts, ScreensScope } from '../types.ts';
import { readRevision } from '../widgets/read-revision.ts';
import { previewOutput } from './constants.ts';
import type { DrawnError } from './constants.ts';
import { readHasPhoto } from './read-has-photo.ts';
import { readPageFiles } from './read-page-files.ts';
import { readWidgetCopies } from './read-widget-copies.ts';
import { stagePreview } from './stage-preview.ts';
import type { StagedPreview } from './stage-preview.ts';
import type { SceneFile } from './types.ts';
import { writePreview } from './write-preview.ts';

const input = z.strictObject({
  screenID: screenIDField,
  save: z
    .boolean()
    .describe('true keeps the picture in the images library, and returns its imageID too.')
    .optional(),
});

const refusalSchema = z.discriminatedUnion('kind', [
  refusals.noScreen,
  refusals.screenOff,
  refusals.imagesOff,
]);

export function buildPreview(kit: ScreensKit, parts: ScreensParts) {
  const libraryType = parts.options.library?.subjectType;

  const output = previewOutput.extend({
    // The picture in the images library, or null when it was not saved there.
    imageID: libraryType === undefined ? z.null() : field.id(libraryType).nullable(),
  });

  return kit.operation({
    description: `Draws a picture of a screen at its size, from what it shows now, and returns the picture as a file with the last ${String(PAGE_MEMORY.errors)} errors of the page in each region, and the time of each. Use it after screens_place or screens_set_layout to check how the whole screen looks. To see one widget that is on no screen, use screens_preview_widget. The picture is drawn fresh, so it leaves out what somebody did on the page, such as an open menu. An offline screen gives its errors and no picture. It refuses a screen that is off.`,
    input,
    output,
    refusal: refusalSchema,
    describeRefusal: describeScreensRefusal,
    check: async (given, tx) => {
      if (given.save === true && parts.options.library === null) {
        return refuse({ kind: 'images-off' });
      }

      const found = await readScreen(tx, parts, given.screenID, { isOn: true });

      return found.kind === 'refused' ? refuse(found.refusal) : undefined;
    },
    impact: (given) => ({
      ...REVISION_IMPACT,
      uses: [{ type: SCREEN_TYPE, id: given.screenID }],
    }),
    describe: (given) => ({
      sentence:
        given.save === true
          ? 'Draw a picture of a screen, and keep it in the images library'
          : 'Draw a picture of a screen',
      fields: [],
    }),
    prepare: (given, context) => stageScreen(parts, context, given),
    apply: async (tx, given, preview) => {
      const found = await readScreen(tx, parts, given.screenID, { isOn: true });

      if (found.kind === 'refused') {
        return refuse(found.refusal);
      }

      if (preview === null) {
        return refuse({ kind: 'no-screen' });
      }

      const written = await writePreview(tx, parts, preview);

      const library = parts.options.library;

      if (preview.saved === null || library === null) {
        return done({ ...written, imageID: null });
      }

      const kept = await library.save(tx.wired, preview.saved, {
        hasPhoto: preview.hasPhoto,
        copies: preview.copies,
      });

      return done({ ...written, picture: kept.fileID, imageID: kept.imageID });
    },
  });
}

type Given = z.infer<typeof input>;

interface StagedScreen extends StagedPreview {
  // Whether any copy of a picture on the screen is marked as a photo.
  readonly hasPhoto: boolean;
}

async function stageScreen(
  parts: ScreensParts,
  context: PrepareContext<ScreensScope>,
  given: Given,
): Promise<StagedScreen | null> {
  const screenID = given.screenID;
  const targets: TicketTarget[] = [];

  // Stands in for the tickets of the live pages: each target is served below its place in the list.
  const tickets = {
    issue: (ticket: Pick<Ticket, 'target'>) => {
      targets.push(ticket.target);

      return String(targets.length - 1);
    },
  };

  const read = await context.read(async (tx) => {
    const found = await readScreen(tx, parts, screenID, { isOn: true });

    return found.kind === 'refused'
      ? null
      : {
          built: await readScene(tx, parts, tickets, found.row),
          isOnline: parts.live.isOnline(screenID, tx.nowMs),
          nowMs: tx.nowMs,
        };
  });

  if (read === null) {
    return null;
  }

  const current = read.built.scene;

  const hasLayout = (current.layout?.regions ?? []).some(
    (region) => region.page !== null || region.background !== null,
  );

  // A show covers the layout, and either of them covers the idle scene, so the picture needs only one.
  const scene = {
    ...current,
    layout: current.show === null ? current.layout : null,
    idle: current.show === null && !hasLayout ? current.idle : [],
  };

  const paths = new Set(
    [scene.show?.block, ...scene.idle].flatMap((block) =>
      block?.kind === 'picture' ? [block.path] : [],
    ),
  );

  const errors = (current.layout?.regions ?? []).flatMap((region): DrawnError[] =>
    region.page === null
      ? []
      : parts.live
          .listErrors(region.page)
          .map((error) => ({ region: region.region, atMs: error.atMs, message: error.message })),
  );

  const size = read.isOnline ? parts.live.pickSize(screenID) : null;

  if (size === null) {
    const reason = 'The screen is offline. Try again once it is back.';

    return { staged: null, saved: null, reason, size: null, errors, copies: [], hasPhoto: false };
  }

  const files: SceneFile[] = [];

  const copies = new Map<string, SubjectRef>();

  let hasPhoto = false;

  for (const [index, target] of targets.entries()) {
    const folder = String(index);
    const isShown = target.kind === 'page' ? scene.layout !== null : paths.has(folder);

    if (isShown) {
      const made = await readTarget(parts, context, target, folder);

      files.push(...made.files);

      hasPhoto ||= made.hasPhoto;

      for (const copied of made.copied) {
        copies.set(`${copied.type}/${copied.id}`, copied);
      }
    }
  }

  const staged = await stagePreview(context, parts, {
    name: scene.name,
    scene,
    files,
    size,
    errors,
    openRegions: new Set(
      (current.layout?.regions ?? []).flatMap((region) =>
        isPageOpen(parts, region.page, read.nowMs) ? [region.region] : [],
      ),
    ),
    nowMs: read.nowMs,
    copies: copies.size === 0 ? [{ type: SCREEN_TYPE, id: screenID }] : [...copies.values()],
    library: given.save === true ? parts.options.library : null,
  });

  return { ...staged, errors: collectNewestErrors(staged.errors), hasPhoto };
}

interface ReadTarget {
  readonly files: readonly SceneFile[];
  readonly copied: readonly SubjectRef[];
  readonly hasPhoto: boolean;
}

async function readTarget(
  parts: ScreensParts,
  context: PrepareContext<ScreensScope>,
  target: TicketTarget,
  folder: string,
): Promise<ReadTarget> {
  const reading = { screens: parts, read: context.read };
  const originalParts = { files: parts.files, library: parts.options.library };

  if (target.kind === 'picture') {
    const answer = await readFileAnswer(reading, target.fileID);

    const originals = await context.read((tx) =>
      readOriginals(tx, originalParts, target.originalID),
    );

    return {
      files: answer === null ? [] : [{ path: folder, answer }],
      copied: [{ type: FILE_SUBJECT_TYPE, id: target.fileID }, ...originals],
      hasPhoto: target.isPhoto,
    };
  }

  const shown = await context.read(async (tx) => {
    const revision = await readRevision(tx, parts.versions, target.widgetID, target.revision);

    return revision === null
      ? { copied: [], hasPhoto: false }
      : {
          copied: await readWidgetCopies(tx, originalParts, revision),
          hasPhoto: await readHasPhoto(tx, revision),
        };
  });

  return {
    files: await readPageFiles(
      reading,
      { ...target, readInputs: () => readInstanceInputs(reading.read, target.instanceID) },
      folder,
    ),
    ...shown,
  };
}

// Whether a tab runs the page in its published revision, so that it tells of the page's own faults.
function isPageOpen(
  parts: Pick<ScreensParts, 'live'>,
  page: ScenePage | null,
  nowMs: number,
): boolean {
  return (
    page !== null &&
    parts.live.listViews(page.shownID, nowMs).some((view) => view.revision === page.revision)
  );
}

// The newest errors of each region, oldest first.
function collectNewestErrors(errors: readonly DrawnError[]): DrawnError[] {
  const regions = Map.groupBy(errors, (one) => one.region);

  return [...regions.values()].flatMap((own) =>
    own.toSorted((one, other) => one.atMs - other.atMs).slice(-PAGE_MEMORY.errors),
  );
}
