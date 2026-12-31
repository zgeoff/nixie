import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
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

const pressed = css({
  '& button[aria-pressed=true]': {
    backgroundColor: 'sky',
    color: 'onBright',
    boxShadow: '0 3px {colors.lipSky}',
  },
});

// Lists every file, the images alone, or the rest.
export function FileFilter(props: FileFilterProps): ReactNode {
  return (
    <div aria-label="Filter files" className={`${pageStyles.actions} ${pressed}`} role="group">
      {filters.map((filter) => (
        <button
          aria-pressed={props.kind === filter.kind}
          className={pageStyles.button}
          key={filter.label}
          onClick={() => {
            props.onKind(filter.kind);
          }}
          type="button"
        >
          {filter.label}
        </button>
      ))}
    </div>
  );
}
