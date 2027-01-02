import {
  FieldGrid,
  Inline,
  Pressable,
  Section,
  Select,
  Stack,
  TextField,
} from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { AccountControls } from '../../system/modules/account-controls.tsx';
import { AccountPicker } from '../../system/modules/account-picker.tsx';
import { buildSettingsChange, toSettingsDraft } from './build-settings-change.ts';
import type { SettingsDraft } from './build-settings-change.ts';
import type { CallsRead } from './types.ts';
import { useCallsChange } from './use-calls-change.ts';

interface SettingsFormProps {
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

  const isUnavailable = !props.voices.includes(draft.voice);

  const canSave =
    !change.isPending &&
    !priceError &&
    (!isUnavailable || draft.voice === props.settings.voice) &&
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
    <>
      <Section title="Settings">
        <form
          aria-label="Call settings"
          onSubmit={(event) => {
            event.preventDefault();

            if (canSave) {
              change.mutate(next);
            }
          }}
        >
          <Stack>
            <FieldGrid>
              <AccountPicker
                connectionID={draft.connectionID}
                onPick={(connectionID) => {
                  editChoice({ connectionID });
                }}
                purpose="live-speech"
              />
              <TextField
                autoCapitalize="none"
                hint="Another account or model clears the price."
                label="Model"
                onChange={(event) => {
                  editChoice({ model: event.target.value });
                }}
                placeholder="Model ID"
                required
                spellCheck={false}
                type="text"
                value={draft.model}
              />
              <Select
                label="Voice"
                missingOption={
                  isUnavailable
                    ? { label: `${draft.voice} (unavailable)`, value: draft.voice }
                    : undefined
                }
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
              </Select>
              <TextField
                error={priceError}
                hint="Blank leaves the cost of a call unknown in Spending."
                inputMode="decimal"
                label="Dollars a minute"
                max="1000"
                min="0"
                onChange={(event) => {
                  edit({ dollarsPerMinute: event.target.value, isPriceEdited: true });
                }}
                placeholder="Unknown"
                step="any"
                type="number"
                value={draft.dollarsPerMinute}
              />
              <TextField
                hint="10 to 120"
                inputMode="numeric"
                label="Seconds to ring"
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
                onChange={(event) => {
                  edit({ reconnectLine: event.target.value });
                }}
                required
                type="text"
                value={draft.reconnectLine}
              />
            </FieldGrid>
            <Inline>
              <Pressable disabled={!canSave} kind="sky" label="Save" size="medium" type="submit" />
              {props.hasCall ? <p>The current call keeps its voice, model and price.</p> : null}
            </Inline>
            <PressWait press={save.press} />
            <PressError error={change.error}>The settings did not change.</PressError>
          </Stack>
        </form>
      </Section>
      {draft.connectionID === null ? null : (
        <AccountControls account={{ connectionID: draft.connectionID }} purpose="live-speech" />
      )}
    </>
  );
}
