import { ErrorNote, Inline, Note, Pressable, SettingRow, TextField } from '@heynixie/design-system';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { PressError } from '../../../system/act/press-error.tsx';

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
    <form
      aria-label="Heartbeat"
      onSubmit={(event) => {
        event.preventDefault();

        if (canWrite) {
          write.mutate(heartbeat.minutes);
        }
      }}
    >
      <SettingRow
        control={(ids) => (
          <Inline>
            <TextField
              aria-describedby={ids.describedBy}
              aria-invalid={heartbeat === null}
              aria-label="Minutes between heartbeats"
              disabled={write.isPending}
              inputMode="numeric"
              label="Heartbeat"
              labelPlacement="hidden"
              onChange={(event) => {
                setDraft({ text: event.target.value, over: props.minutes });

                write.reset();
              }}
              placeholder="Off"
              size={4}
              suffix="min"
              value={text}
            />
            <Pressable
              disabled={!canWrite}
              kind="sky"
              label={write.isPending ? 'Saving…' : 'Save'}
              size="small"
              type="submit"
            />
          </Inline>
        )}
        hint={
          heartbeat === null ? (
            <ErrorNote>
              Write a whole number of minutes from 1, or leave it blank for off.
            </ErrorNote>
          ) : (
            'Wake idle agents. Clear to turn off.'
          )
        }
        label="Heartbeat"
      >
        {props.waitingForPress}
        {saved ? <Note role="status">Saved.</Note> : null}
        {draft === null ? null : (
          <PressError error={write.error}>The heartbeat did not change.</PressError>
        )}
      </SettingRow>
    </form>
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
