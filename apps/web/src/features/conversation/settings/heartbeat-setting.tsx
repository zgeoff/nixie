import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import { css } from '../../../styled-system/css';
import { Pressable } from '../../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../../system/errors/describe-press-error.ts';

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
    <div className={css({ textStyle: 'note' })}>
      <form
        aria-label="Heartbeat"
        className={css({
          display: 'grid',
          gridTemplateColumns: 'minmax(max-content, 1fr) minmax(0, 5rem) auto auto',
          alignItems: 'center',
          gap: 'clamp(5px, 1.8vw, 10px)',
        })}
        onSubmit={(event) => {
          event.preventDefault();

          if (canWrite) {
            write.mutate(heartbeat.minutes);
          }
        }}
      >
        <label htmlFor={fieldID} className={css({ textStyle: 'menuGroup' })}>
          Heartbeat
        </label>
        <input
          className={css({ width: 'full', minWidth: '0', paddingInline: '1', textAlign: 'center' })}
          aria-label="Minutes between heartbeats"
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
        <span className={css({ color: 'text.muted' })}>min</span>
        <Pressable
          kind="sky"
          size="small"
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
        <p id={hintID} className={css({ color: 'text.muted', marginTop: '1' })}>
          Wake idle agents. Clear to turn off.
        </p>
      )}
      {props.waitingForPress}
      {saved ? <p role="status">Saved.</p> : null}
      {draft !== null && write.isError ? (
        <p role="alert">{describePressError('The heartbeat did not change.', write.error)}</p>
      ) : null}
    </div>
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
