import { useNavigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { use } from 'react';
import { css } from '../../styled-system/css';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { formatOutsideText } from '../../system/text/format-outside-text.ts';
import { TakeOverRequestContext } from './take-over-request-context.ts';

const notice = css({
  alignItems: 'center',
  backgroundColor: 'bg.needsYou',
  borderRadius: 'panel',
  display: 'flex',
  flexWrap: 'wrap',
  textStyle: 'note',
  gap: '3',
  marginInline: 'auto',
  maxWidth: '3xl',
  overflowWrap: 'anywhere',
  paddingBlock: '3',
  marginBlock: '2',
  '& > span': {
    flex: '1 1 18rem',
    minWidth: '0',
    maxHeight: '20dvh',
    overflowY: 'auto',
    whiteSpace: 'pre-wrap',
  },
  paddingInline: '4',
  width: 'full',
});

// The assistant asks you to take over the computer, so every page says why until the ask ends.
export function HandOverNotice(): ReactNode {
  const navigate = useNavigate();
  const request = use(TakeOverRequestContext);

  if (request.reason === null) {
    return null;
  }

  return (
    <div className={css({ paddingInline: '3' })}>
      <div className={notice} role="status">
        <span tabIndex={0} role="region" aria-label="Reason for taking over">
          <strong className={css({ display: 'block', textStyle: 'waitingTitle' })}>
            nixie asks you to take over the computer.
          </strong>{' '}
          {formatOutsideText(request.reason)}
          {request.isAsked ? (
            <strong className={css({ display: 'block', textStyle: 'noteStrong' })}>
              {request.isChecking
                ? 'Checking whether the assistant still needs you.'
                : 'Waiting for the desktop before requesting control.'}
            </strong>
          ) : null}
        </span>
        <Pressable
          kind="pink"
          size="medium"
          label={request.isAsked ? 'Cancel take-over' : 'Take over'}
          onClick={() => {
            if (request.isAsked) {
              request.clear();

              return;
            }

            request.ask();
            void navigate({ to: '/computer' });
          }}
        />
      </div>
    </div>
  );
}
