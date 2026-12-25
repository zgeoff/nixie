import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { NotificationsRead } from './types.ts';

export interface WaitsFormProps {
  readonly settings: NotificationsRead['settings'];
}

// nixie hears that a page is on screen each minute, so a shorter wait would alert while you look.
const minPresenceSeconds = 90;
const maxSeconds = 86_400;

// The two waits before a notification goes out.
export function WaitsForm(props: WaitsFormProps): ReactNode {
  const settings = props.settings;
  const press = usePress('notifications.change-settings', settings);
  const [batch, setBatch] = useState(String(settings.batchSeconds));
  const [presence, setPresence] = useState(String(settings.presenceSeconds));

  const change = useMutation({
    mutationFn: () =>
      runOperation(press, { batchSeconds: Number(batch), presenceSeconds: Number(presence) }),
  });

  return (
    <form
      aria-label="Waits"
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();
        change.mutate();
      }}
    >
      <h2 className={pageStyles.subheading}>Before nixie tells you</h2>
      <div className={pageStyles.form}>
        <label>
          Seconds to wait for more{' '}
          <input
            max={maxSeconds}
            min={1}
            onChange={(event) => {
              setBatch(event.target.value);
            }}
            required
            step={1}
            type="number"
            value={batch}
          />
        </label>
        <label>
          Seconds after you last looked at nixie{' '}
          <input
            max={maxSeconds}
            min={minPresenceSeconds}
            onChange={(event) => {
              setPresence(event.target.value);
            }}
            required
            step={1}
            type="number"
            value={presence}
          />
        </label>
      </div>
      <button className={pageStyles.button} disabled={change.isPending} type="submit">
        Save
      </button>
      {change.isError ? (
        <p role="alert">{describePressError('The waits did not change.', change.error)}</p>
      ) : null}
    </form>
  );
}
