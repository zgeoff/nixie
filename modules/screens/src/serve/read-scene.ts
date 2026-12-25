import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import type { Scene, SceneBlock, ScenePage, SceneRegion } from '@heynixie/screen-page';
import { buildInputKey } from '../instances/build-input-key.ts';
import { readScreenName } from '../operations/read-screen-name.ts';
import type { ScreenRow } from '../state/read-screen-row.ts';
import { readShownScreen } from '../state/read-shown-screen.ts';
import type { RegionPage, ShownBlock } from '../state/read-shown-screen.ts';
import type { ScreensParts, ScreensRead } from '../types.ts';
import { DEFAULT_ENTRY } from '../widgets/read-page-source.ts';
import { readRevision } from '../widgets/read-revision.ts';
import { buildFramePath } from './build-frame-path.ts';
import type { Tickets } from './create-tickets.ts';
import type { TicketTarget } from './types.ts';

export interface BuiltScene {
  readonly scene: Scene;

  // when something on the screen ends by itself next, or null
  readonly nextEndAtMs: number | null;
}

type SceneParts = Pick<ScreensParts, 'live' | 'options' | 'versions'>;

// Everything that one browser draws now, with an address for each of its pages and pictures.
export async function readScene(
  tx: ScreensRead,
  parts: SceneParts,
  tickets: Pick<Tickets, 'issue'>,
  row: ScreenRow,
): Promise<BuiltScene> {
  const shown = await readShownScreen(tx, row, tx.nowMs);

  const issue = (target: TicketTarget): string =>
    tickets.issue({ sessionID: row.session_id, screenID: row.screen_id, target });

  const toBlock = (shownID: string, block: ShownBlock): SceneBlock =>
    block.kind === 'markdown'
      ? block
      : {
          kind: 'picture',
          path: issue({
            kind: 'picture',
            shownID,
            fileID: block.fileID,
            originalID: block.originalID,
            isPhoto: block.isPhoto,
          }),
          fit: block.fit,
        };

  const regions: SceneRegion[] = [];

  for (const region of shown.layout?.regions ?? []) {
    const { regionID: _regionID, page: placed, ...place } = region;
    const page = placed === null ? null : await readPage(tx, parts, issue, placed);

    regions.push({ ...place, page });
  }

  const show = shown.show;
  const idle = shown.idle;

  return {
    scene: {
      screenID: row.screen_id,
      name: await readScreenName(tx, parts.options, row.session_id),
      isOn: row.is_on === 1,
      show:
        show === null ? null : { shownID: show.shownID, block: toBlock(show.shownID, show.block) },
      layout:
        shown.layout === null
          ? null
          : { columns: [...shown.layout.columns], rows: [...shown.layout.rows], regions },
      idle: idle === null ? [] : idle.blocks.map((block) => toBlock(idle.shownID, block)),
    },
    nextEndAtMs: shown.nextEndAtMs,
  };
}

async function readPage(
  tx: ScreensRead,
  parts: SceneParts,
  issue: (target: TicketTarget) => string,
  page: RegionPage,
): Promise<ScenePage | null> {
  const instance = page.instance;
  const widgetID = instance.widgetID;

  const revision = await readRevision(tx, parts.versions, widgetID, instance.revision);

  if (revision === null) {
    return null;
  }

  const body = revision.body;
  const manifest = body.manifest;
  const forgottenIDs: string[] = [];

  for (const file of [...body.files, ...body.images]) {
    const heldIDs = file.originalID === null ? [file.fileID] : [file.fileID, file.originalID];

    // A copy goes with a picture of the library too, which no forgotten file tells of.
    const isErased = await tx.readIsErased({ type: FILE_SUBJECT_TYPE, id: file.fileID });

    const isCopyGone = file.originalID !== null && isErased;

    forgottenIDs.push(
      ...heldIDs.filter((fileID) => isCopyGone || parts.live.isForgottenFile(fileID)),
    );
  }

  const ticket = issue({
    kind: 'page',
    shownID: page.shownID,
    instanceID: instance.instanceID,
    widgetID,
    revision: instance.revision,
    forgottenIDs,
  });

  return {
    shownID: page.shownID,
    instanceID: instance.instanceID,
    widgetID,
    name: instance.name,
    revision: instance.revision,
    path: buildFramePath(ticket, manifest.entry ?? DEFAULT_ENTRY),
    inputs: instance.inputs,
    inputKey: buildInputKey(instance.inputs),
    events: manifest.events ?? null,
    sources: (manifest.sources ?? []).map((source) => source.url),
  };
}
