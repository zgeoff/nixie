import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import { css } from '../../../styled-system/css';
import { Pressable } from '../../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';

interface HeartbeatSettingProps {
  readonly minutes: number | null;
  readonly isCatchingUp: boolean;
  readonly writeHeartbeat: (minutes: number | null) => Promise<void>;
  readonly waitingForPress?: ReactNode;
}

interface Draft {
  readonly text: string;
  readonly over: number | null;
}

export function HeartbeatSetting(props: HeartbeatSettingProps): ReactNode {
  const headingID = useId();
  const hintID = useId();
  const fieldID = useId();
  const [draft, setDraft] = useState<Draft | null>(null);
  const write = useMutation({ mutationFn: props.writeHeartbeat });

  // Keep the receipt when the read catches up with a save. A different interval retires it,
  // even if a later change happens to put the old value back.
  if (draft !== null && draft.over !== props.minutes) {
    const isOurSave = (write.isPending || write.isSuccess) && write.variables === props.minutes;
    const current = isOurSave ? { text: String(props.minutes ?? ''), over: props.minutes } : null;

    setDraft(current);
  }

  const text = draft?.text ?? String(props.minutes ?? '');
  const heartbeat = parseHeartbeat(text);
  const saved = draft !== null && write.isSuccess;

  const canWrite =
    heartbeat !== null && draft !== null && !saved && !props.isCatchingUp && !write.isPending;

  return (
    <section aria-labelledby={headingID} className={css({ display: 'grid', gap: '2' })}>
      <h2 className={css({ textStyle: 'menuPlace' })} id={headingID}>
        Heartbeat
      </h2>
      <form
        aria-labelledby={headingID}
        className={css({
          display: 'grid',
          gridTemplateColumns: 'auto minmax(0, 1fr) auto',
          alignItems: 'center',
          gap: '3',
        })}
        onSubmit={(event) => {
          event.preventDefault();

          if (canWrite) {
            write.mutate(heartbeat.minutes);
          }
        }}
      >
        <label htmlFor={fieldID} className={css({ textStyle: 'menuGroup' })}>
          Minutes<span className={css({ srOnly: true })}> between heartbeats</span>
        </label>
        <input
          className={css({ width: 'full', minWidth: '0' })}
          id={fieldID}
          aria-invalid={heartbeat === null}
          placeholder="Off"
          aria-describedby={hintID}
          disabled={write.isPending}
          inputMode="numeric"
          onChange={(event) => {
            setDraft({ text: event.target.value, over: props.minutes });

            write.reset();
          }}
          value={text}
        />
        <Pressable
          kind="sky"
          size="medium"
          type="submit"
          label={write.isPending ? 'Saving…' : 'Save'}
          disabled={!canWrite}
        />
      </form>
      {heartbeat === null ? (
        <p id={hintID} role="status" className={css({ textStyle: 'noteStrong' })}>
          Write a whole number of minutes from 1, or leave it blank for off.
        </p>
      ) : (
        <p id={hintID} className={pageStyles.muted}>
          Give each agent a turn after this many idle minutes. Clear the field to turn it off.
        </p>
      )}
      {props.waitingForPress}
      {saved ? <p role="status">Saved.</p> : null}
      {draft !== null && write.isError ? (
        <p role="alert">{describePressError('The heartbeat did not change.', write.error)}</p>
      ) : null}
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
