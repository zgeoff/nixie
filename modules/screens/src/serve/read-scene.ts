import type { Scene, SceneBlock, ScenePage, SceneRegion } from '@heynixie/screen-page';
import type { Block } from '../events/constants.ts';
import { readScreenName } from '../operations/read-screen-name.ts';
import type { ScreenRow } from '../state/read-screen-row.ts';
import { readShownScreen } from '../state/read-shown-screen.ts';
import type { RegionPage } from '../state/read-shown-screen.ts';
import type { ScreensParts, ScreensRead } from '../types.ts';
import { DEFAULT_ENTRY } from '../widgets/read-page-source.ts';
import { readRevision } from '../widgets/read-revision.ts';
import { buildFramePath } from './build-frame-path.ts';
import type { Tickets } from './create-tickets.ts';
import type { TicketTarget } from './types.ts';

export interface BuiltScene {
  readonly scene: Scene;

  // the tickets that the scene names
  readonly tickets: readonly string[];

  // when something on the screen ends by itself next, or null
  readonly nextEndAtMs: number | null;
}

// Everything that one browser draws now, with an address for each of its pages and pictures.
export async function readScene(
  tx: ScreensRead,
  parts: Pick<ScreensParts, 'options' | 'versions'>,
  tickets: Pick<Tickets, 'issue'>,
  row: ScreenRow,
): Promise<BuiltScene> {
  const shown = await readShownScreen(tx, row, tx.nowMs);

  const issued: string[] = [];

  const issue = (target: TicketTarget): string => {
    const ticket = tickets.issue({ sessionID: row.session_id, screenID: row.screen_id, target });

    issued.push(ticket);

    return ticket;
  };

  const toBlock = (shownID: string, block: Block): SceneBlock =>
    block.kind === 'markdown'
      ? block
      : {
          kind: 'picture',
          path: issue({ kind: 'picture', shownID, fileID: block.fileID }),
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
    tickets: issued,
    nextEndAtMs: shown.nextEndAtMs,
  };
}

async function readPage(
  tx: ScreensRead,
  parts: Pick<ScreensParts, 'versions'>,
  issue: (target: TicketTarget) => string,
  page: RegionPage,
): Promise<ScenePage | null> {
  const instance = page.instance;
  const widgetID = instance.widgetID;

  const revision = await readRevision(tx, parts.versions, widgetID, instance.revision);

  if (revision === null) {
    return null;
  }

  const manifest = revision.body.manifest;

  const ticket = issue({
    kind: 'page',
    shownID: page.shownID,
    instanceID: instance.instanceID,
    widgetID,
    revision: instance.revision,
  });

  return {
    shownID: page.shownID,
    instanceID: instance.instanceID,
    widgetID,
    name: instance.name,
    revision: instance.revision,
    path: buildFramePath(ticket, manifest.entry ?? DEFAULT_ENTRY),
    inputs: instance.inputs,
    inputKey: instance.eventID,
    events: manifest.events ?? null,
    sources: (manifest.sources ?? []).map((source) => source.url),
  };
}
