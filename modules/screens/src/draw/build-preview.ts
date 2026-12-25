import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import { done, refuse } from '@heynixie/kernel';
import type { PrepareContext, SubjectRef } from '@heynixie/kernel';
import { z } from 'zod';
import { REVISION_IMPACT, SCREEN_TYPE } from '../constants.ts';
import type { ScreensKit } from '../define-screens-kit.ts';
import { refusals, screenIDField } from '../operations/constants.ts';
import { describeScreensRefusal } from '../operations/describe-screens-refusal.ts';
import { readScreen } from '../operations/read-screen.ts';
import { readFileAnswer } from '../serve/read-file-answer.ts';
import { readScene } from '../serve/read-scene.ts';
import type { Ticket, TicketTarget } from '../serve/types.ts';
import { readInstanceInputs } from '../state/read-instance-inputs.ts';
import type { ScreensParts, ScreensScope } from '../types.ts';
import { readRevision } from '../widgets/read-revision.ts';
import { previewOutput } from './constants.ts';
import type { DrawnError } from './constants.ts';
import { listWidgetCopies } from './list-widget-copies.ts';
import { readPageFiles } from './read-page-files.ts';
import { stagePreview } from './stage-preview.ts';
import type { StagedPreview } from './stage-preview.ts';
import type { SceneFile } from './types.ts';
import { writePreview } from './write-preview.ts';

const input = z.strictObject({ screenID: screenIDField });
const refusalSchema = z.discriminatedUnion('kind', [refusals.noScreen, refusals.screenOff]);

export function buildPreview(kit: ScreensKit, parts: ScreensParts) {
  return kit.operation({
    description:
      'Draws a picture of a screen at its size, from what it shows now, and returns the picture as a file with the last errors that its pages reported. Use it after screens_place or screens_set_layout to check how the whole screen looks. To see one widget that is on no screen, use screens_preview_widget. The picture is drawn fresh, so it leaves out what somebody did on the page, such as an open menu. An offline screen gives its errors and no picture.',
    input,
    output: previewOutput,
    refusal: refusalSchema,
    describeRefusal: describeScreensRefusal,
    check: async (given, tx) => {
      const found = await readScreen(tx, parts, given.screenID, { isOn: true });

      return found.kind === 'refused' ? refuse(found.refusal) : undefined;
    },
    impact: (given) => ({
      ...REVISION_IMPACT,
      uses: [{ type: SCREEN_TYPE, id: given.screenID }],
    }),
    describe: () => ({ sentence: 'Draw a picture of a screen', fields: [] }),
    prepare: (given, context) => stageScreen(parts, context, given.screenID),
    apply: async (tx, given, preview) => {
      const found = await readScreen(tx, parts, given.screenID, { isOn: true });

      if (found.kind === 'refused') {
        return refuse(found.refusal);
      }

      if (preview === null) {
        return refuse({ kind: 'no-screen' });
      }

      const written = await writePreview(tx, parts, preview);

      return done(written);
    },
  });
}

async function stageScreen(
  parts: ScreensParts,
  context: PrepareContext<ScreensScope>,
  screenID: string,
): Promise<StagedPreview | null> {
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
        };
  });

  if (read === null) {
    return null;
  }

  // A show covers the layout, so the picture needs none of it.
  const scene =
    read.built.scene.show === null ? read.built.scene : { ...read.built.scene, layout: null };

  const errors = (read.built.scene.layout?.regions ?? []).flatMap((region): DrawnError[] =>
    region.page === null
      ? []
      : parts.live
          .listErrors(region.page.shownID)
          .map((error) => ({ region: region.region, message: error.message })),
  );

  const size = read.isOnline ? parts.live.pickSize(screenID) : null;

  if (size === null) {
    const reason = 'The screen is offline. Try again once it is back.';

    return { staged: null, reason, size: null, errors, copies: [] };
  }

  const files: SceneFile[] = [];

  const copies = new Map<string, SubjectRef>();

  for (const [index, target] of targets.entries()) {
    const isShown = target.kind === 'page' ? scene.layout !== null : true;

    if (isShown) {
      const made = await readTarget(parts, context, target, String(index));

      files.push(...made.files);

      for (const copied of made.copied) {
        copies.set(`${copied.type}/${copied.id}`, copied);
      }
    }
  }

  return stagePreview(context, parts, {
    name: scene.name,
    scene,
    files,
    size,
    errors,
    copies: copies.size === 0 ? [{ type: SCREEN_TYPE, id: screenID }] : [...copies.values()],
  });
}

interface ReadTarget {
  readonly files: readonly SceneFile[];
  readonly copied: readonly SubjectRef[];
}

async function readTarget(
  parts: ScreensParts,
  context: PrepareContext<ScreensScope>,
  target: TicketTarget,
  folder: string,
): Promise<ReadTarget> {
  const reading = { screens: parts, read: context.read };

  if (target.kind === 'picture') {
    const answer = await readFileAnswer(reading, target.fileID);

    return {
      files: answer === null ? [] : [{ path: folder, answer }],
      copied: [target.fileID, target.originalID].map((id) => ({ type: FILE_SUBJECT_TYPE, id })),
    };
  }

  const revision = await context.read((tx) =>
    readRevision(tx, parts.versions, target.widgetID, target.revision),
  );

  return {
    files: await readPageFiles(
      reading,
      { ...target, readInputs: () => readInstanceInputs(reading.read, target.instanceID) },
      folder,
    ),
    copied: revision === null ? [] : listWidgetCopies(revision),
  };
}
