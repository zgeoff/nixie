import { versioned } from '@heynixie/versions';
import type { ScreensTables } from '../types.ts';
import { widgetBody } from './constants.ts';

export type WidgetVersions = ReturnType<typeof createWidgetVersions>;

// Each widget as one versioned item, whose versions are its revisions.
export function createWidgetVersions() {
  return versioned<ScreensTables>()({
    owner: 'screens',
    type: 'widget',
    body: widgetBody,
    undo: false,
  });
}
