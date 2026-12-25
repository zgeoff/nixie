import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { pageStyles } from '../../system/shell/page-styles.ts';

export interface CopiedAddressProps {
  readonly label: string;
  readonly address: string;
}

const shownAddress = css({ fontFamily: 'mono', userSelect: 'all' });

// An address to paste in Google's console. One press selects all of it, for a browser that lets no
// page copy.
export function CopiedAddress(props: CopiedAddressProps): ReactNode {
  const copy = useMutation({
    mutationFn: () => navigator.clipboard.writeText(props.address),
  });

  return (
    <div aria-label={props.label} role="group">
      <p>
        {props.label}: <code className={shownAddress}>{props.address}</code>
      </p>
      <button
        className={pageStyles.button}
        onClick={() => {
          copy.mutate();
        }}
        type="button"
      >
        Copy
      </button>
      {copy.isSuccess ? <p role="status">Copied.</p> : null}
      {copy.isError ? (
        <p role="alert">Your browser did not copy it. Select the address and copy it yourself.</p>
      ) : null}
    </div>
  );
}
