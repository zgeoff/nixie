import type { ImportRecord } from '@heynixie/events/import';
import type { SubjectRef } from '@heynixie/kernel';
import type { PackageFile } from '@heynixie/screen-page';
import type { InstanceWords } from '../events/constants.ts';
import type { WidgetManifest } from '../widgets/constants.ts';

// A file of one revision, by the bytes it holds.
interface ImportedWidgetFile {
  readonly path: string;
  readonly fileID: string;
  readonly mediaType: string;
}

// A declared picture of one revision: the widget's own copy of a file that nixie holds already.
export interface ImportedWidgetImage {
  // what the page's own script calls it
  readonly earlierID: string;
  readonly originalID: string;

  // the picture that holds the original and what that came from, whose forget takes the copy too
  readonly lineage: readonly SubjectRef[];
  readonly fileID: string;
  readonly isPhoto: boolean;
}

export interface ImportedRevision {
  readonly atMs: number;

  // null for a revision whose words the earlier system could no longer open
  readonly body: {
    readonly name: string;

    // names no picture, because images does
    readonly manifest: WidgetManifest;
    readonly files: readonly ImportedWidgetFile[];
    readonly images: readonly ImportedWidgetImage[];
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

  // the bytes of every file and picture that a revision names, by the ID of the widget's own file
  readonly contents: ReadonlyMap<string, Uint8Array>;
}

export interface ImportedPackage {
  readonly packageID: string;

  // the file that keeps all of the package's files in one
  readonly fileID: string;
  readonly name: string;
  readonly version: string;
  readonly publisher: string;

  // the registry's sha512
  readonly integrity: string;
  readonly atMs: number;
  readonly files: readonly PackageFile[];
}

export interface ScreensImport {
  readonly widgets: readonly ImportedWidget[];
  readonly packages: readonly ImportedPackage[];

  // when the earlier system stopped, for a change whose own time it never kept
  readonly endedAtMs: number;
  readonly actorID: string;
}

export interface ScreensImportIDs {
  readonly newID: () => string;

  // a short ID for a package or a file, which had none that anybody saw
  readonly newShortID: (kind: 'package' | 'file') => string;
}

export interface ImportedContent {
  readonly fileID: string;
  readonly bytes: Uint8Array;
  readonly sealed: Uint8Array;
}

export interface ScreensImportEvents {
  readonly records: readonly ImportRecord[];
  readonly contents: readonly ImportedContent[];
}
