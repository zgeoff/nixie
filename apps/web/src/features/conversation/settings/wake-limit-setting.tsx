import { useMutation } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import { css } from '../../../styled-system/css';
import { ActionFailureError } from '../../../system/act/action-failure-error.ts';
import { Pressable } from '../../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';

interface WakeLimitSettingProps {
  readonly limit: { readonly times: number; readonly isDamaged: boolean };
  readonly isCatchingUp: boolean;
  readonly readFailure?: ReactNode;
  readonly writeLimit: (times: number) => Promise<void>;
  readonly waitingForPress?: ReactNode;
}

export function WakeLimitSetting(props: WakeLimitSettingProps): ReactNode {
  const headingID = useId();
  const inputID = useId();
  const hintID = useId();
  const current = props.limit.times;
  const [draft, setDraft] = useState<string | null>(null);
  const hasReadFailure = props.readFailure !== undefined && props.readFailure !== null;
  const text = draft ?? (hasReadFailure ? '' : String(current));
  const times = parseWakeLimit(text);

  const write = useMutation({
    mutationFn: props.writeLimit,
    onSuccess: () => {
      setDraft(null);
    },
  });

  const hasChange = props.limit.isDamaged || times !== current;
  const asked = write.error instanceof ActionFailureError && write.error.result.kind === 'asked';
  const isReady = !props.isCatchingUp && !hasReadFailure;
  const canWrite = times !== null && hasChange && isReady && !write.isPending && !asked;

  return (
    <section aria-labelledby={headingID} className={pageStyles.stack}>
      <div className={css({ display: 'grid', gap: '2' })}>
        <h2 className={pageStyles.subheading} id={headingID}>
          Messages between agents
        </h2>
        {props.readFailure ?? (
          <p className={css({ textStyle: 'message' })}>
            Agents can wake each other <strong>{formatWakeLimit(current)}</strong>, even across
            threads.
            {current === 0 ? null : (
              <>
                {' '}
                At the limit, nixie saves their next message without waking anyone. Your next
                message starts a new count.
              </>
            )}
          </p>
        )}
      </div>
      <form
        aria-labelledby={headingID}
        className={css({ display: 'grid', gap: '2', minWidth: '0' })}
        onSubmit={(event) => {
          event.preventDefault();

          if (canWrite) {
            write.mutate(times);
          }
        }}
      >
        {props.limit.isDamaged && !hasReadFailure ? (
          <p role="alert">
            nixie can't read the number you set, so it uses {props.limit.times} until you set it
            again.
          </p>
        ) : null}
        <label htmlFor={inputID} className={css({ textStyle: 'menuPlace' })}>
          Times in a row agents may wake each other
        </label>
        <div className={pageStyles.actions}>
          <input
            aria-describedby={hintID}
            aria-invalid={times === null && !hasReadFailure}
            className={css({
              flex: '0 1 10.5rem',
              _phone: { flexBasis: '8rem' },
              fontVariantNumeric: 'tabular-nums',
              textStyle: 'panelTitle',
            })}
            id={inputID}
            inputMode="numeric"
            onChange={(event) => {
              setDraft(event.target.value);

              write.reset();
            }}
            readOnly={write.isPending}
            value={text}
          />
          <Pressable
            disabled={!canWrite}
            kind="sky"
            label={write.isPending ? 'Saving…' : 'Save'}
            size="medium"
            type="submit"
          />
          {write.isSuccess && !hasReadFailure && !props.limit.isDamaged ? (
            <p role="status">
              {write.variables === current
                ? 'Saved.'
                : 'The limit changed again. Check the current value above.'}
            </p>
          ) : null}
        </div>
        {times === null && !hasReadFailure ? (
          <p id={hintID} role="status">
            Write a whole number, or 0 for no limit.
          </p>
        ) : (
          <p id={hintID} className={pageStyles.muted}>
            Enter 0 for no limit. Changes apply to new messages in all threads.
          </p>
        )}
        {props.isCatchingUp && !hasReadFailure ? <p role="status">Checking the limit…</p> : null}
        {props.waitingForPress}
        {asked && hasChange ? (
          <p role="status">
            Review this change in{' '}
            <Link className={pageStyles.link} to="/approvals">
              Approvals
            </Link>
            .
          </p>
        ) : null}
        {write.isError && !asked ? (
          <p role="alert">{describePressError('The setting did not change.', write.error)}</p>
        ) : null}
      </form>
    </section>
  );
}

function parseWakeLimit(text: string): number | null {
  const trimmed = text.trim();
  const times = Number(trimmed);

  return /^\d+$/u.test(trimmed) && Number.isSafeInteger(times) ? times : null;
}

function formatWakeLimit(times: number): string {
  if (times === 0) {
    return 'without a limit';
  }

  return times === 1 ? 'once' : `up to ${String(times)} times in a row`;
}
