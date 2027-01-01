import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import { describePressError } from '../../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';

interface HeartbeatSettingProps {
  readonly minutes: number | null;
  readonly isCatchingUp: boolean;

  // Saves the minutes, and answers whether the page now shows what nixie holds.
  readonly writeHeartbeat: (minutes: number | null) => Promise<boolean>;
  readonly waitingForPress?: ReactNode;
}

export function HeartbeatSetting(props: HeartbeatSettingProps): ReactNode {
  const headingID = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? String(props.minutes ?? '');
  const heartbeat = parseHeartbeat(text);

  const write = useMutation({
    mutationFn: props.writeHeartbeat,

    // A page that did not load again still holds the old minutes, so what you saved stays in the field.
    onSuccess: (isCurrent) => {
      if (isCurrent) {
        setDraft(null);
      }
    },
  });

  const canWrite = heartbeat !== null && !props.isCatchingUp && !write.isPending;

  return (
    <section aria-labelledby={headingID} className={pageStyles.stack}>
      <h2 className={pageStyles.subheading} id={headingID}>
        Heartbeat
      </h2>
      <p className={pageStyles.muted}>
        Each agent here gets a turn of its own once it has been idle this long. Leave it blank for
        off.
      </p>
      <form
        aria-labelledby={headingID}
        className={pageStyles.form}
        onSubmit={(event) => {
          event.preventDefault();

          if (canWrite) {
            write.mutate(heartbeat.minutes);
          }
        }}
      >
        <label>
          Minutes between heartbeats{' '}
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
        {heartbeat === null ? (
          <p role="status">Write a whole number of minutes from 1, or leave it blank for off.</p>
        ) : null}
        {props.waitingForPress}
        {write.isSuccess ? <p role="status">Saved.</p> : null}
        {write.isError ? (
          <p role="alert">{describePressError('The heartbeat did not change.', write.error)}</p>
        ) : null}
      </form>
    </section>
  );
}

// The minutes the text asks for, null for a blank one, or nothing for text that is neither.
function parseHeartbeat(text: string): { readonly minutes: number | null } | null {
  const trimmed = text.trim();

  if (trimmed === '') {
    return { minutes: null };
  }

  const minutes = Number(trimmed);

  return /^\d+$/u.test(trimmed) && Number.isSafeInteger(minutes) && minutes > 0
    ? { minutes }
    : null;
}
