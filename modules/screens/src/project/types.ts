import type { Files } from '@heynixie/files';
import type { AddedFile } from '../events/constants.ts';
import type { ProjectFile, WidgetBody, WidgetManifest } from '../widgets/constants.ts';
import type { WidgetVersions } from '../widgets/create-widget-versions.ts';
import type { PathRefusal } from './build-edited-files.ts';

export type ProjectChange =
  | {
      readonly put: {
        readonly path: string;
        readonly text?: string | undefined;
        readonly fileID?: string | undefined;
        readonly mediaType?: string | undefined;
      };
    }
  | {
      readonly replace: { readonly path: string; readonly find: string; readonly replace: string };
    }
  | { readonly move: { readonly path: string; readonly to: string } }
  | { readonly remove: { readonly path: string } }
  | { readonly manifest: Partial<WidgetManifest> }
  | { readonly name: string };

export type EditRefusal =
  | PathRefusal
  | { readonly kind: 'stale'; readonly revision: number }
  | { readonly kind: 'missing' }

  // the file that a change copies in can't be opened
  | { readonly kind: 'no-original'; readonly fileID: string }

  // the text is missing, or there more than once
  | { readonly kind: 'no-match'; readonly path: string }
  | { readonly kind: 'too-large'; readonly limit: 'file' | 'project' | 'total' }
  | { readonly kind: 'name-taken'; readonly name: string }
  | { readonly kind: 'bad-widget'; readonly problems: readonly string[] };

export interface EditRequest {
  // Null makes a widget.
  readonly widget: { readonly widgetID: string; readonly base: number } | null;

  // The revision whose files and manifest the changes go on, or null to start from nothing.
  readonly from: number | null;
  readonly changes: readonly ProjectChange[];
}

// A file whose bytes wait for the write that keeps them, and what it was copied from.
export interface StagedCopy extends Omit<AddedFile, 'isPhoto'> {
  readonly originalID: string | null;

  // the widget's file whose text was changed to make this one, or null
  readonly changedID: string | null;
}

export interface StagedEdit {
  readonly kind: 'staged';
  readonly widget: EditRequest['widget'];
  readonly body: WidgetBody;
  readonly added: readonly StagedCopy[];
}

export interface RefusedEdit {
  readonly kind: 'refused';
  readonly refusal: EditRefusal;
}

export type StageResult = StagedEdit | RefusedEdit;

export interface ProjectParts {
  readonly files: Pick<Files, 'readBytes' | 'readOwn' | 'stage'>;
  readonly versions: Pick<WidgetVersions, 'read' | 'subjectType'>;
}

// A file of an edit that has its bytes here, and that the widget may not hold yet.
export interface NewFile {
  readonly path: string;
  readonly mediaType: string;
  readonly data: Uint8Array;
  readonly originalID: string | null;

  // the widget's file whose text was changed to make this one
  readonly changedID?: string | null;
}

export type EditFile = ProjectFile | NewFile;
