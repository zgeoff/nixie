import type { ListedScreen, ListedWidget } from '../types.ts';

// A wall screen that is on and shows nothing.
export function buildMockListedScreen(changes: Partial<ListedScreen> = {}): ListedScreen {
  return {
    screenID: 'scn_hall',
    name: 'Hall tablet',
    kind: 'screen',
    isSignedIn: true,
    sessionID: 'session-hall',
    isOn: true,
    isOnline: true,
    offlineSince: null,
    sentLastMessage: false,
    size: null,
    showing: null,
    layout: null,
    savedLayouts: [],
    ...changes,
  };
}

// A published widget with one instance that no screen shows.
export function buildMockListedWidget(changes: Partial<ListedWidget> = {}): ListedWidget {
  return {
    widgetID: 'wdg_tides',
    name: 'Tides',
    description: null,
    revision: 1,
    publishedRevision: 1,
    isRetired: false,
    instances: [
      {
        instanceID: 'wdi_1',
        name: 'Tides at the pier',
        inputs: { port: 'North' },
        isRetired: false,
        screenIDs: [],
      },
    ],
    ...changes,
  };
}
