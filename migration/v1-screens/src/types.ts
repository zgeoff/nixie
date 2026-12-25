import type { ScreensImport } from '@heynixie/screens/import';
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

export interface V1Region {
  readonly region: string;

  // the record of what it showed
  readonly sequence: number;
}

export interface V1Layout {
  readonly deviceID: string;

  // null for the layout that the screen showed when v1 stopped
  readonly saved: { readonly savedID: string; readonly name: string } | null;
  readonly atMs: number;

  // the record of its grid
  readonly sequence: number;
  readonly regions: readonly V1Region[];
}

export interface V1Record {
  readonly payload: unknown;
}

export interface V1ScreensSource {
  readonly widgets: readonly V1Widget[];
  readonly deviceNames: ReadonlyMap<string, string>;
  readonly layouts: readonly V1Layout[];

  // each record that a layout names, by its sequence
  readonly records: ReadonlyMap<number, V1Record>;

  // name@version of each package
  readonly packages: readonly string[];
  readonly erasingProjects: number;
  readonly blobs: ReadonlyMap<string, Uint8Array>;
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
  readonly body: { readonly manifest: unknown; readonly files: readonly OpenedFile[] } | null;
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

export interface LeftOut {
  readonly what: string;
  readonly detail: string;
}

// A widget that v1 had published, for the conversion to publish again under v2's rules.
export interface PlannedPublish {
  readonly widgetID: string;
  readonly name: string;

  // null when v2 holds no such revision
  readonly revision: number | null;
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
