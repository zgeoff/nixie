import type { CheckedTables } from '@heynixie/db/migration';
import type { Definitions, Log } from '@heynixie/log/records';
import { z } from 'zod';

export type ProjectTables = CheckedTables<{
  project_copies: { project_id: string; sequence: number };
  projects: {
    project_id: string;
    scope: string;
    key_id: string;
    head: string;
    state: 'active' | 'erasing';
  };
  project_revisions: {
    revision: string;
    project_id: string;
    operation: string;
    sequence: number;
    manifest: Uint8Array<ArrayBuffer>;
  };
  project_versions: { blob_id: string; project_id: string; size: number; digest: string };
  project_pending: { stage_id: string; key_id: string | null; blob_ids: string };
  project_pins: { project_id: string; reference: string; revision: string };
  project_blobs: { blob_id: string; sealed: Uint8Array<ArrayBuffer> };
}>;

export interface BlobStore {
  readonly put: (id: string, sealed: Uint8Array<ArrayBuffer>) => Promise<void>;
  readonly get: (id: string) => Promise<Uint8Array<ArrayBuffer> | null>;
  readonly remove: (id: string) => Promise<void>;
}

export interface ProjectContext {
  readonly log: Log;
  readonly definitions: () => Definitions;
  readonly blobs: BlobStore;
  readonly limits: { readonly projectBytes: number; readonly totalBytes: number };
}

export interface Snapshot {
  readonly project: string;
  readonly revision: string;
}

export type Change =
  | { readonly put: string; readonly bytes: Uint8Array; readonly mediaType: string }
  | { readonly move: string; readonly to: string }
  | { readonly remove: string };

export type FileRef = { readonly path: string } | { readonly file: string };

export type Edit =
  | { readonly name: string; readonly changes: readonly Change[] }
  | { readonly expected: Snapshot; readonly changes: readonly Change[] }
  | { readonly expected: Snapshot; readonly restore: string };

export type Failure =
  | { readonly error: 'stale'; readonly current: Snapshot }
  | {
      readonly error: 'missing' | 'invalid_path' | 'conflict' | 'unavailable';
      readonly path?: string;
    }
  | { readonly error: 'too_large'; readonly limit: 'total' | 'project' };

const fileSchema = z.object({
  path: z.string(),
  file: z.string(),
  size: z.int().nonnegative(),
  mediaType: z.string(),
  blob: z.string(),
  digest: z.string(),
});

export const manifestSchema = z.object({
  name: z.string(),
  salt: z.string(),
  fingerprint: z.string(),
  files: z.array(fileSchema),
});

export type Manifest = z.infer<typeof manifestSchema>;

export type Version = Manifest['files'][number];

export type Entry = Pick<Version, 'path' | 'file' | 'size' | 'mediaType'>;

export interface PendingVersion {
  readonly digest: string;
  readonly blob: string;
  readonly bytes: Uint8Array<ArrayBuffer>;
}

export interface Tree {
  readonly files: Version[];
  readonly pending: PendingVersion[];
}

export interface Staged {
  readonly scope: string;
  readonly operation: string;
  readonly fingerprint: string;
  readonly snapshot: Snapshot;
  readonly write: null | {
    readonly stageID: string;
    readonly keyID: string;
    readonly expected: Snapshot | null;
    readonly manifest: Uint8Array<ArrayBuffer>;
    readonly versions: readonly {
      readonly blob: string;
      readonly size: number;
      readonly digest: string;
    }[];
  };
}
