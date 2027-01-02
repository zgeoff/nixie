import type { ReactNode } from 'react';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { FileKind } from './types.ts';

export interface FileFilterProps {
  readonly kind: FileKind | undefined;
  readonly onKind: (kind: FileKind | undefined) => void;
}

// An older bookmark may still limit this page to one kind of file.
export function FileFilter(props: FileFilterProps): ReactNode {
  return props.kind === undefined ? null : (
    <div className={pageStyles.actions}>
      <span className={pageStyles.muted}>
        {props.kind === 'image' ? 'Image files only' : 'Other files only'}
      </span>
      <Pressable
        label="Show all files"
        kind="plain"
        size="small"
        icon="close"
        onClick={() => {
          props.onKind(undefined);
        }}
      />
    </div>
  );
}
