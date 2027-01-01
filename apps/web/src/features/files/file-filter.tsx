import type { ReactNode } from 'react';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { FileKind } from './types.ts';

export interface FileFilterProps {
  readonly kind: FileKind | undefined;
  readonly onKind: (kind: FileKind | undefined) => void;
}

const filters: readonly { readonly kind: FileKind | undefined; readonly label: string }[] = [
  { kind: undefined, label: 'All' },
  { kind: 'image', label: 'Images' },
  { kind: 'other', label: 'Other files' },
];

// Lists every file, the images alone, or the rest.
export function FileFilter(props: FileFilterProps): ReactNode {
  return (
    <div aria-label="Filter files" className={pageStyles.actions} role="group">
      {filters.map((filter) => (
        <Pressable
          aria-pressed={props.kind === filter.kind}
          key={filter.label}
          kind={props.kind === filter.kind ? 'sky' : 'plain'}
          label={filter.label}
          onClick={() => {
            props.onKind(filter.kind);
          }}
          size="small"
        />
      ))}
    </div>
  );
}
