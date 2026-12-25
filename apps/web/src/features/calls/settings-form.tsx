import type { ReactNode } from 'react';
import { useState } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { buildSettingsChange, toSettingsDraft } from './build-settings-change.ts';
import type { SettingsDraft } from './build-settings-change.ts';
import type { CallsRead } from './types.ts';
import { useCallsChange } from './use-calls-change.ts';

export interface SettingsFormProps {
  readonly settings: CallsRead['settings'];
  readonly voices: readonly string[];
}

// Rendered under a key of the settings that it edits, so a change from another device shows here, and
// do not disturb, which has its own switch, takes nothing back that you typed.
export function SettingsForm(props: SettingsFormProps): ReactNode {
  const save = useCallsChange('calls.change', props.settings);
  const change = save.change;
  const [draft, setDraft] = useState(() => toSettingsDraft(props.settings));
  const next = buildSettingsChange(props.settings, draft);

  const edit = (patch: Partial<SettingsDraft>): void => {
    setDraft({ ...draft, ...patch });
  };

  return (
    <form
      aria-label="Call settings"
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();
        change.mutate(next);
      }}
    >
      <h2 className={pageStyles.subheading}>Settings</h2>
      <p className={pageStyles.muted}>A new voice, model or price counts from the next call.</p>
      <TextField
        label="Model"
        onChange={(model) => {
          edit({ model });
        }}
        value={draft.model}
      />
      <label className={pageStyles.form}>
        Voice{' '}
        <select
          onChange={(event) => {
            edit({ voice: event.target.value });
          }}
          value={draft.voice}
        >
          {props.voices.map((voice) => (
            <option key={voice} value={voice}>
              {voice}
            </option>
          ))}
        </select>
      </label>
      <label className={pageStyles.form}>
        Dollars a minute{' '}
        <input
          max="1000"
          min="0"
          onChange={(event) => {
            edit({ dollarsPerMinute: event.target.value });
          }}
          step="any"
          type="number"
          value={draft.dollarsPerMinute}
        />
      </label>
      <p className={pageStyles.muted}>
        Another model clears the price. No call starts until you set one.
      </p>
      <label className={pageStyles.form}>
        Seconds a ring waits{' '}
        <input
          max="120"
          min="10"
          onChange={(event) => {
            edit({ ringSeconds: event.target.value });
          }}
          required
          type="number"
          value={draft.ringSeconds}
        />
      </label>
      <label className={pageStyles.form}>
        Rings an hour, at most{' '}
        <input
          max="20"
          min="1"
          onChange={(event) => {
            edit({ ringsPerHour: event.target.value });
          }}
          required
          type="number"
          value={draft.ringsPerHour}
        />
      </label>
      <label className={pageStyles.check}>
        <input
          checked={draft.ringsInQuietHours}
          onChange={(event) => {
            edit({ ringsInQuietHours: event.target.checked });
          }}
          type="checkbox"
        />
        Let nixie ring in quiet hours
      </label>
      <TextField
        label="What the call says after a dropped connection"
        onChange={(reconnectLine) => {
          edit({ reconnectLine });
        }}
        value={draft.reconnectLine}
      />
      <TextField
        label="What the call says when its allowance is used up"
        onChange={(allowanceLine) => {
          edit({ allowanceLine });
        }}
        value={draft.allowanceLine}
      />
      <button
        className={pageStyles.button}
        disabled={change.isPending || Object.keys(next).length === 0}
        type="submit"
      >
        Save
      </button>
      <PressWait press={save.press} />
      {change.isError ? (
        <p role="alert">{describePressError('The settings did not change.', change.error)}</p>
      ) : null}
    </form>
  );
}

interface TextFieldProps {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
}

function TextField(props: TextFieldProps): ReactNode {
  return (
    <label className={pageStyles.form}>
      {props.label}{' '}
      <input
        onChange={(event) => {
          props.onChange(event.target.value);
        }}
        required
        type="text"
        value={props.value}
      />
    </label>
  );
}
