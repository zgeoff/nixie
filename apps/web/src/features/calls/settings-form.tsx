import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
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
  readonly hasCall: boolean;
}

// Rendered under a key of the settings that it edits, so a change from another device shows here, and
// do not disturb, which has its own switch, takes nothing back that you typed.
export function SettingsForm(props: SettingsFormProps): ReactNode {
  const save = useCallsChange('calls.change', props.settings);
  const change = save.change;
  const [draft, setDraft] = useState(() => toSettingsDraft(props.settings));
  const model = draft.model.trim();

  const next = buildSettingsChange(props.settings, {
    ...draft,
    model,
    reconnectLine: draft.reconnectLine.trim(),
  });

  const priceError =
    draft.dollarsPerMinute !== '' && Number(draft.dollarsPerMinute) < 0
      ? 'Enter a price of 0 or more, or leave it blank.'
      : undefined;

  const unavailable = !props.voices.includes(draft.voice);

  const canSave =
    !change.isPending &&
    !priceError &&
    (!unavailable || draft.voice === props.settings.voice) &&
    Object.keys(next).length > 0;

  const edit = (patch: Partial<SettingsDraft>): void => {
    setDraft({ ...draft, ...patch });
  };

  // A price belongs to one account and model, so another choice clears it and the saved one restores it.
  const editChoice = (patch: Partial<Pick<SettingsDraft, 'connectionID' | 'model'>>): void => {
    const chosen = { ...draft, ...patch };
    const chosenModel = chosen.model.trim();

    if (chosenModel === model && chosen.connectionID === draft.connectionID) {
      setDraft(chosen);

      return;
    }

    const saved = toSettingsDraft(props.settings);
    const isSaved = chosenModel === saved.model && chosen.connectionID === saved.connectionID;

    setDraft({
      ...chosen,
      dollarsPerMinute: isSaved ? saved.dollarsPerMinute : '',
      isPriceEdited: false,
    });
  };

  return (
    <form
      aria-label="Call settings"
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();

        if (canSave) {
          change.mutate(next);
        }
      }}
    >
      <h2 className={pageStyles.subheading}>Settings</h2>
      <AccountPicker
        purpose="live-speech"
        connectionID={draft.connectionID}
        onPick={(connectionID) => {
          editChoice({ connectionID });
        }}
      />
      <div
        className={css({
          display: 'grid',
          gap: '4',
          gridTemplateColumns: {
            base: 'minmax(0, 1fr)',
            md: 'minmax(0, 1fr) minmax(0, 1.5fr) minmax(0, 1fr)',
          },
        })}
      >
        <label
          className={css({
            display: 'flex',
            flexDirection: 'column',
            minWidth: '0',
            gap: '6px',
            textStyle: 'menuGroup',
          })}
        >
          Voice
          <select
            className={css({ width: 'full', fontWeight: 'normal', fontFamily: 'words' })}
            onChange={(event) => {
              edit({ voice: event.target.value });
            }}
            value={draft.voice}
          >
            {unavailable ? (
              <option disabled value={draft.voice}>
                {draft.voice} (unavailable)
              </option>
            ) : null}
            {props.voices.map((voice) => (
              <option key={voice} value={voice}>
                {voice}
              </option>
            ))}
          </select>
        </label>
        <TextField
          label="Model"
          placeholder="Model ID"
          required
          type="text"
          autoCapitalize="none"
          spellCheck={false}
          onChange={(event) => {
            editChoice({ model: event.target.value });
          }}
          value={draft.model}
        />
        <TextField
          label="Dollars a minute"
          placeholder="Unknown"
          hint={
            draft.dollarsPerMinute === ''
              ? 'Without a price, you’ll see an unknown cost in Spending.'
              : 'Enter a new price if you switch accounts or models.'
          }
          max="1000"
          min="0"
          inputMode="decimal"
          {...(priceError ? { error: priceError } : {})}
          onChange={(event) => {
            edit({ dollarsPerMinute: event.target.value, isPriceEdited: true });
          }}
          step="any"
          type="number"
          value={draft.dollarsPerMinute}
        />
      </div>

      <div
        className={css({
          display: 'grid',
          gap: '4',
          gridTemplateColumns: { base: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) minmax(0, 2.5fr)' },
        })}
      >
        <TextField
          label="Ring duration (seconds)"
          hint="10 to 120 seconds"
          inputMode="numeric"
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
          label="Message on reconnect"
          required
          type="text"
          onChange={(event) => {
            edit({ reconnectLine: event.target.value });
          }}
          value={draft.reconnectLine}
        />
      </div>
      <div className={pageStyles.actions}>
        <Pressable kind="sky" size="medium" label="Save" disabled={!canSave} type="submit" />
        {props.hasCall ? (
          <p className={pageStyles.muted}>The current call keeps its voice, model and price.</p>
        ) : null}
      </div>
      <PressWait press={save.press} />
      {change.isError ? (
        <p role="alert">{describePressError('The settings did not change.', change.error)}</p>
      ) : null}
    </form>
  );
}
