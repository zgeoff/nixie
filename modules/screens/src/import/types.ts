import type { ImportRecord } from '@heynixie/events/import';
import type { GridPayload, InstanceWords } from '../events/constants.ts';
import type { WidgetManifest } from '../widgets/constants.ts';

// A file of one revision, by the bytes it holds.
interface ImportedWidgetFile {
  readonly path: string;
  readonly fileID: string;
  readonly mediaType: string;
}

export interface ImportedRevision {
  readonly atMs: number;

  // null for a revision whose words the earlier system could no longer open
  readonly body: {
    readonly name: string;
    readonly manifest: WidgetManifest;
    readonly files: readonly ImportedWidgetFile[];
  } | null;
}

export interface ImportedInstance {
  readonly instanceID: string;
  readonly name: string;
  readonly inputs: InstanceInputs;
  readonly isRetired: boolean;
}

type InstanceInputs = InstanceWords['inputs'];

export interface ImportedWidget {
  readonly widgetID: string;
  readonly revisions: readonly [ImportedRevision, ...ImportedRevision[]];
  readonly isRetired: boolean;
  readonly instances: readonly ImportedInstance[];

  // the bytes of every file that a revision names, by the file's ID
  readonly contents: ReadonlyMap<string, Uint8Array>;
}

// A saved layout of a screen that showed the earlier system.
export interface ImportedLayout {
  readonly layoutID: string;
  readonly name: string;
  readonly savedAtMs: number;
  readonly grid: GridPayload;
  readonly regions: readonly { readonly regionID: string; readonly instanceID: string | null }[];
}

export interface ImportedScreen {
  readonly screenID: string;
  readonly atMs: number;
  readonly layouts: readonly ImportedLayout[];
}

export interface ScreensImport {
  readonly widgets: readonly ImportedWidget[];
  readonly screens: readonly ImportedScreen[];

  // when the earlier system stopped, for a change whose own time it never kept
  readonly endedAtMs: number;
  readonly actorID: string;
}

export interface ScreensImportIDs {
  readonly newID: () => string;

  // a short ID for a screen, a layout or a file, which had none that anybody saw
  readonly newShortID: (kind: 'screen' | 'layout' | 'file') => string;
}

export interface ImportedContent {
  readonly fileID: string;
  readonly sealed: Uint8Array;
}

export interface ScreensImportEvents {
  readonly records: readonly ImportRecord[];
  readonly contents: readonly ImportedContent[];
}
