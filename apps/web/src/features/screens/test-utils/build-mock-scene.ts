import type { Scene, ScenePage, SceneRegion } from '@heynixie/screen-page';

// A screen that is on and shows nothing.
export function buildMockScene(changes: Partial<Scene> = {}): Scene {
  return {
    screenID: 'scn_hall',
    name: 'Hall tablet',
    isOn: true,
    show: null,
    layout: null,
    idle: [],
    ...changes,
  };
}

export function buildMockScenePage(changes: Partial<ScenePage> = {}): ScenePage {
  return {
    shownID: 'shown-tides',
    instanceID: 'wdi_tides',
    widgetID: 'wdg_tides',
    name: 'Tides',
    revision: 1,
    path: 'ticket-tides/index.html',
    inputs: { port: 'North' },
    inputKey: 'key-1',
    events: null,
    sources: [],
    ...changes,
  };
}

// A region over the one track of a grid.
export function buildMockSceneRegion(changes: Partial<SceneRegion> = {}): SceneRegion {
  return {
    region: 'main',
    column: 1,
    row: 1,
    columnSpan: 1,
    rowSpan: 1,
    background: null,
    page: null,
    ...changes,
  };
}
