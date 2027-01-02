import { css } from '@heynixie/design-system/css';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { buildLockViewQuery } from './build-lock-view-query.ts';
import type { ConfirmedCode } from './types.ts';

export interface RecoveryCodeProps {
  readonly code: ConfirmedCode;
}

// Shows a new recovery code, until another tab makes a newer one, so that this one opens nothing.
export function RecoveryCode(props: RecoveryCodeProps): ReactNode {
  const nixie = useNixieClient();
  const lock = useQuery(buildLockViewQuery(nixie));

  if (lock.data?.lock?.recoveryCopy !== props.code.view.recoveryCopy) {
    return (
      <p role="alert">
        The recovery code that this page showed was replaced, so it opens nothing now. Use the newer
        one.
      </p>
    );
  }

  return (
    <section
      className={css({
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr)',
        gap: '3',
        marginBlock: '3',
        backgroundColor: 'bg.needsYou',
        padding: '4',
        borderRadius: 'panel',
        borderWidth: 'press',
        borderColor: 'border.card',
        boxShadow: '4px 5px 0 {colors.bright.pink}',
      })}
    >
      <h3 className={pageStyles.subheading}>Your recovery code</h3>
      <p>
        Write it down now and keep it away from this device. nixie shows it once. If you lose every
        passkey and this code, whatever is locked stays locked for good.
      </p>
      <output
        aria-label="Recovery code"
        className={css({
          backgroundColor: 'bg.card',
          borderRadius: 'panelField',
          padding: '3',
          fontFamily: 'mono',
          fontSize: 'lg',
          overflowWrap: 'anywhere',
          wordSpacing: '0.25em',
        })}
      >
        {props.code.text}
      </output>
    </section>
  );
}
