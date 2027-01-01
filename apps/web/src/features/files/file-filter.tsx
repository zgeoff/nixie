import type { ReactNode } from 'react';
import { SegmentedControl } from '../../system/design/segmented-control/segmented-control.tsx';
import type { FileKind } from './types.ts';

export interface FileFilterProps {
  readonly kind: FileKind | undefined;
  readonly onKind: (kind: FileKind | undefined) => void;
}

const filters = [
  { value: undefined, label: 'All' },
  { value: 'image', label: 'Images' },
  { value: 'other', label: 'Other files' },
] as const;

// Lists every file, the images alone, or the rest.
export function FileFilter(props: FileFilterProps): ReactNode {
  return (
    <SegmentedControl
      label="Filter files"
      options={filters}
      value={props.kind}
      onChange={props.onKind}
    />
  );
}
