import type { ReactNode } from 'react';
import { useState } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { AccountPicker } from '../../system/modules/account-picker.tsx';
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
      <AccountPicker
        purpose="live-speech"
        connectionID={draft.connectionID}
        onPick={(connectionID) => {
          edit({ connectionID, dollarsPerMinute: '', isPriceEdited: false });
        }}
      />
      <TextField
        label="Model"
        placeholder="Model ID"
        required
        type="text"
        onChange={(event) => {
          edit({ model: event.target.value, dollarsPerMinute: '', isPriceEdited: false });
        }}
        value={draft.model}
      />
      <label className={pageStyles.field}>
        Voice{' '}
        <select
          className={pageStyles.select}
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
      <TextField
        label="Dollars a minute"
        placeholder="0.05"
        max="1000"
        min="0"
        onChange={(event) => {
          edit({ dollarsPerMinute: event.target.value, isPriceEdited: true });
        }}
        step="any"
        type="number"
        value={draft.dollarsPerMinute}
      />
      <p className={pageStyles.muted}>
        Another account or model clears the price. The cost of a call is unknown until you set one.
      </p>
      <TextField
        label="Seconds a ring waits"
        hint="Choose between 10 and 120 seconds."
        max="120"
        min="10"
        onChange={(event) => {
          edit({ ringSeconds: event.target.value });
        }}
        required
        type="number"
        value={draft.ringSeconds}
      />
      <TextField
        label="What the call says after a dropped connection"
        required
        type="text"
        onChange={(event) => {
          edit({ reconnectLine: event.target.value });
        }}
        value={draft.reconnectLine}
      />
      <div>
        <Pressable
          kind="sky"
          size="medium"
          label="Save"
          disabled={change.isPending || Object.keys(next).length === 0}
          type="submit"
        />
      </div>
      <PressWait press={save.press} />
      {change.isError ? (
        <p role="alert">{describePressError('The settings did not change.', change.error)}</p>
      ) : null}
    </form>
  );
}
