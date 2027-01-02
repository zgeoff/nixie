import { Inline, Notice, Pressable, Section, Stack, TextField } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import { ChoiceFields } from './choice-fields.tsx';
import { ChoiceSummary } from './choice-summary.tsx';
import { findShownModel } from './find-shown-model.ts';
import { parseWindow } from './parse-window.ts';
import { PressFeedback } from './press-feedback.tsx';
import type { ModelsRead, ShownChoice } from './types.ts';
import { useModelsChange } from './use-models-change.ts';

interface RoleFormProps {
  readonly role: 'conversation' | 'small';
  readonly label: string;

  // What the role does with no model of its own, or null for a role that needs one.
  readonly none: string | null;
  readonly models: ModelsRead;
}

interface Draft {
  readonly choice: ShownChoice | null;
}

// Picks the model of one role, and how much one of its requests may hold.
export function RoleForm(props: RoleFormProps): ReactNode {
  const models = props.models;
  const role = props.role;
  const headingID = useId();
  const current = models[role]?.choice ?? null;
  const waiting = models[role]?.waiting ?? null;

  // null follows what nixie has, until the user picks something else.
  const [draft, setDraft] = useState<Draft | null>(null);
  const [windowDraft, setWindowDraft] = useState<string | null>(null);

  const discard = () => {
    setDraft(null);
    setWindowDraft(null);
  };

  const saving = useModelsChange('models.choose', models, discard);
  const picked = draft === null ? current : draft.choice;

  const most =
    picked === null ? 0 : (findShownModel(models.providers, picked)?.model.contextWindow ?? 0);

  const kept = role === 'small' ? null : models.contextWindows[role];
  const tokens = windowDraft === null ? kept : parseWindow(windowDraft, most);
  const hasWindow = role !== 'small' && most > 0;

  // A number typed for another model counts for nothing once the field is gone.
  const isWindowTyped = hasWindow && windowDraft !== null;
  const isChanged = draft !== null || isWindowTyped;
  const canSave = isChanged && (!isWindowTyped || tokens !== undefined) && !saving.isPending;

  const limitHint =
    !isWindowTyped && kept !== null && kept > most
      ? `This model holds ${formatCount(most)}. Your limit of ${formatCount(kept)} still applies to larger models.`
      : `Leave it blank for ${formatCount(most)}. With a lower limit, nixie summarises long threads sooner, whichever model they use.`;

  return (
    <Section
      detail={
        role === 'conversation'
          ? 'Agents use this unless you choose another model for an agent or a thread.'
          : 'Writes the line that says what an agent is doing during a long reply.'
      }
      id={headingID}
      level={3}
      size="group"
      title={props.label}
    >
      {current === null ? null : (
        <p>
          <ChoiceSummary choice={current} models={models} />
        </p>
      )}
      {waiting === null ? null : (
        <div role="alert">
          <Notice tone="pink">{waiting}</Notice>
        </div>
      )}
      <form
        aria-labelledby={headingID}
        onSubmit={(event) => {
          event.preventDefault();

          if (!canSave) {
            return;
          }

          saving.mutate({
            ...(draft === null ? {} : { [role]: picked }),
            ...(isWindowTyped && tokens !== undefined
              ? { contextWindows: { [role]: tokens } }
              : {}),
          });
        }}
      >
        <Stack>
          <ChoiceFields
            current={current}
            isDisabled={saving.isPending}
            none={props.none}
            onPick={(choice) => {
              setDraft({ choice });
            }}
            picked={picked}
            providers={models.providers}
            purpose={role === 'small' ? 'activity' : 'conversation'}
          >
            {hasWindow ? (
              <TextField
                disabled={saving.isPending}
                error={
                  isWindowTyped && tokens === undefined
                    ? `Enter a whole number from 1 to ${formatCount(most)}.`
                    : undefined
                }
                hint={limitHint}
                inputMode="numeric"
                label="Most tokens in one request"
                onChange={(event) => {
                  setWindowDraft(event.target.value);
                }}
                placeholder={String(most)}
                value={windowDraft ?? (kept === null ? '' : String(kept))}
              />
            ) : null}
          </ChoiceFields>
          <Inline>
            <Pressable
              disabled={!canSave}
              kind="sky"
              label={saving.isPending ? 'Saving…' : 'Save'}
              size="medium"
              type="submit"
            />
            {isChanged ? (
              <Pressable
                disabled={saving.isPending}
                kind="plain"
                label="Discard changes"
                onClick={discard}
                size="medium"
              />
            ) : null}
          </Inline>
          <PressFeedback error={saving.error} press={saving.press} waiting="The choice">
            The choice was not saved.
          </PressFeedback>
        </Stack>
      </form>
    </Section>
  );
}

function formatCount(count: number): string {
  return count.toLocaleString('en');
}
