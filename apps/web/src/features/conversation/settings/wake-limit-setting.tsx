import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import { describePressError } from '../../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';

interface WakeLimitSettingProps {
  readonly limit: { readonly times: number; readonly isDamaged: boolean };
  readonly isCatchingUp: boolean;
  readonly writeLimit: (times: number) => Promise<void>;
  readonly waitingForPress?: ReactNode;
}

export function WakeLimitSetting(props: WakeLimitSettingProps): ReactNode {
  const headingID = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? String(props.limit.times);
  const times = parseWakeLimit(text);

  const write = useMutation({
    mutationFn: props.writeLimit,
    onSuccess: () => {
      setDraft(null);
    },
  });

  const canWrite = times !== null && !props.isCatchingUp && !write.isPending;

  return (
    <section aria-labelledby={headingID} className={pageStyles.stack}>
      <h2 className={pageStyles.subheading} id={headingID}>
        Messages between agents
      </h2>
      <p className={pageStyles.muted}>
        Agents can wake each other with messages. At the limit, nixie still saves their next message
        and wakes nobody. Write 0 for no limit.
      </p>
      <form
        aria-labelledby={headingID}
        className={pageStyles.form}
        onSubmit={(event) => {
          event.preventDefault();

          if (canWrite) {
            write.mutate(times);
          }
        }}
      >
        {props.limit.isDamaged ? (
          <p role="alert">
            nixie can't read the number you set, so it uses {props.limit.times} until you set it
            again.
          </p>
        ) : null}
        <label>
          Times in a row agents may wake each other{' '}
          <input
            disabled={write.isPending}
            inputMode="numeric"
            onChange={(event) => {
              setDraft(event.target.value);

              write.reset();
            }}
            value={text}
          />
        </label>
        <button className={pageStyles.button} disabled={!canWrite} type="submit">
          Save
        </button>
        {times === null ? <p role="status">Write a whole number, or 0 for no limit.</p> : null}
        {props.waitingForPress}
        {write.isSuccess ? <p role="status">Saved.</p> : null}
        {write.isError ? (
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
