import type { ImportedImage } from '@heynixie/images/import';
import type { PackageFile } from '@heynixie/screen-page';
import type { ImportedPackage, ScreensImport } from '@heynixie/screens/import';
import type { Refusal } from '@heynixie/v1-import/extension';

export interface V1Revision {
  readonly revision: string;
  readonly atMs: number;

  // the sealed list of its files
  readonly manifest: Uint8Array;
}

export interface V1Widget {
  readonly widgetID: string;
  readonly keyID: string;
  readonly publishedRevision: string | null;
  readonly isRetired: boolean;

  // oldest first
  readonly revisions: readonly V1Revision[];
  readonly instances: readonly V1Instance[];
}

interface V1Instance {
  readonly instanceID: string;
  readonly state: Uint8Array;
  readonly isRetired: boolean;
}

interface V1SavedLayout {
  readonly name: string;
  readonly deviceName: string;
}

// What v1 recorded of a package. Its files are in a folder beside the database.
export interface V1Package {
  // name@version
  readonly spec: string;
  readonly integrity: string;
  readonly publisher: string;

  // the bytes of all its files
  readonly bytes: number;
  readonly paths: readonly string[];
  readonly atMs: number;
}

export interface V1ScreensSource {
  readonly widgets: readonly V1Widget[];

  // each device that signed in as a screen, and none of the browsers
  readonly screenNames: readonly string[];
  readonly savedLayouts: readonly V1SavedLayout[];
  readonly packages: readonly V1Package[];
  readonly erasingProjects: number;

  // The sealed bytes of one file. A caller reads them one by one, because all of them may not fit in
  // memory.
  readonly readBlob: (blobID: string) => Uint8Array | null;
  readonly rowCounts: ReadonlyMap<string, number>;
}

export interface OpenedFile {
  readonly path: string;
  readonly mediaType: string;
  readonly blobID: string;
}

export interface OpenedRevision {
  readonly revision: string;
  readonly atMs: number;

  // null when v1's key or a file of it is gone
  readonly body: {
    readonly manifest: unknown;
    readonly manifestBlobID: string;
    readonly files: readonly OpenedFile[];
  } | null;
}

export interface OpenedInstance {
  readonly instanceID: string;
  readonly isRetired: boolean;

  // null when it can't be opened
  readonly state: unknown;
}

export interface OpenedWidget {
  readonly widgetID: string;
  readonly publishedRevision: string | null;
  readonly isRetired: boolean;
  readonly revisions: readonly OpenedRevision[];
  readonly instances: readonly OpenedInstance[];
  readonly contents: ReadonlyMap<string, Uint8Array>;
}

export type OpenedPackage = V1Package & PackageRead;

export type PackageRead =
  | { readonly kind: 'read'; readonly files: readonly PackageFile[] }

  // a file of it is gone or can't be read
  | { readonly kind: 'missing' }

  // v1's record has an odd path or size, or the folder holds something else than the record says
  | { readonly kind: 'differs' };

// The IDs that a package takes in nixie, the same each time that the import asks.
export type PickPackageIDs = (spec: string) => Pick<ImportedPackage, 'packageID' | 'fileID'>;

// A v1 picture that the import of images brought.
export type HeldPicture = ImportedImage;

// The ID of a widget's own copy of a picture, the same each time that the import asks.
export type PickPictureID = (widgetID: string, pictureID: string) => string;

export interface LeftOut {
  readonly what: string;
  readonly detail: string;
}

// A widget that v1 had published, for the conversion to publish again under v2's rules.
export interface PlannedPublish {
  readonly widgetID: string;

  // null when v2 holds no such revision
  readonly revision: number | null;

  // the names of its settings that v2 can't keep
  readonly lost: readonly string[];
  readonly isRetired: boolean;
}

export interface ScreensPlan {
  readonly data: ScreensImport;
  readonly publishes: readonly PlannedPublish[];

  // what a user would look for and not find
  readonly leftOut: readonly LeftOut[];

  // how many rows of each table came in
  readonly imported: ReadonlyMap<string, number>;
  readonly refusals: readonly Refusal[];
}
