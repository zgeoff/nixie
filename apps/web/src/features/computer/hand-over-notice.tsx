import { Notice, Pressable } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useNavigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { use } from 'react';
import { formatOutsideText } from '../../system/text/format-outside-text.ts';
import { TakeOverRequestContext } from './take-over-request-context.ts';

const place = css({
  marginBlock: '2',
  marginInline: 'auto',
  maxWidth: '3xl',
  paddingInline: '3',
  width: 'full',
});

// A long reason scrolls, so it never pushes the page off the screen.
const reason = css({ maxHeight: '20dvh', overflowY: 'auto', whiteSpace: 'pre-wrap' });

// The assistant asks you to take over the computer, so every page says why until the ask ends.
export function HandOverNotice(): ReactNode {
  const navigate = useNavigate();
  const request = use(TakeOverRequestContext);

  if (request.reason === null) {
    return null;
  }

  return (
    <div className={place} role="status">
      <Notice
        action={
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
        }
        title="nixie asks you to take over the computer."
        tone="pink"
      >
        <p aria-label="Reason for taking over" className={reason} role="region" tabIndex={0}>
          {formatOutsideText(request.reason)}
        </p>
        {request.isAsked ? (
          <p>
            {request.isChecking
              ? 'Checking whether the assistant still needs you.'
              : 'Waiting for the desktop before requesting control.'}
          </p>
        ) : null}
      </Notice>
    </div>
  );
}
