import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { use } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { formatOutsideText } from '../../system/text/format-outside-text.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { TakeOverRequestContext } from './take-over-request-context.ts';

const notice = css({
  alignItems: 'center',
  borderTopWidth: '1px',
  display: 'flex',
  flexWrap: 'wrap',
  fontSize: 'sm',
  gap: '3',
  marginInline: 'auto',
  maxWidth: '3xl',
  overflowWrap: 'anywhere',
  paddingBlock: '2',
  paddingInline: '4',
  width: 'full',
});

// The assistant asks you to take over the computer, so every page says why until the ask ends.
export function HandOverNotice(): ReactNode {
  const nixie = useNixieClient();
  const navigate = useNavigate();
  const request = use(TakeOverRequestContext);
  const read = useQuery(buildOperationQuery(nixie, 'computer.read', {}));
  const ask = read.data?.ask ?? null;

  if (ask === null) {
    return null;
  }

  return (
    <div className={notice} role="status">
      <span>nixie asks you to take over the computer: {formatOutsideText(ask.reason)}</span>
      <button
        className={pageStyles.button}
        onClick={() => {
          request.ask();
          void navigate({ to: '/computer' });
        }}
        type="button"
      >
        Take over
      </button>
    </div>
  );
}
