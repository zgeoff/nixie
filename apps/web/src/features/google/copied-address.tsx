import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { Pressable } from '../../system/design/pressable/pressable.tsx';

export interface CopiedAddressProps {
  readonly label: string;
  readonly address: string;
}

const shownAddress = css({
  fontFamily: 'mono',
  userSelect: 'all',
  display: 'block',
  fontSize: 'sm',
  overflowWrap: 'anywhere',
});

// An address to paste in Google's console. One press selects all of it, for a browser that lets no
// page copy.
export function CopiedAddress(props: CopiedAddressProps): ReactNode {
  const copy = useMutation({
    mutationFn: () => navigator.clipboard.writeText(props.address),
  });

  return (
    <div
      className={css({
        display: 'grid',
        alignItems: 'center',
        gridTemplateColumns: 'minmax(0,1fr) auto',
        gap: '3',
        padding: '3',
        backgroundColor: 'bg.slip',
        borderRadius: 'block',
        '& > [role]': { gridColumn: '1 / -1' },
      })}
      aria-label={props.label}
      role="group"
    >
      <p>
        <strong>{props.label}</strong> <code className={shownAddress}>{props.address}</code>
      </p>
      <Pressable
        kind="plain"
        size="small"
        label="Copy"
        onClick={() => {
          copy.mutate();
        }}
      />
      {copy.isSuccess ? <p role="status">Copied.</p> : null}
      {copy.isError ? (
        <p role="alert">Your browser did not copy it. Select the address and copy it yourself.</p>
      ) : null}
    </div>
  );
}
