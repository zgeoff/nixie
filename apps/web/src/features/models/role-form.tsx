import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ChoiceFields } from './choice-fields.tsx';
import { findShownModel } from './find-shown-model.ts';
import { parseWindow } from './parse-window.ts';
import type { ModelsRead, ShownChoice } from './types.ts';
import { useModelsChange } from './use-models-change.ts';

export interface RoleFormProps {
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
      ? `This model holds ${formatCount(most)} tokens. Your saved limit of ${formatCount(kept)} still applies to larger models.`
      : `Leave blank for ${formatCount(most)} tokens. Lower limits trigger earlier summaries for all conversation models.`;

  return (
    <form
      aria-labelledby={headingID}
      className={css({
        display: 'grid',
        gridTemplateColumns: { base: 'minmax(0,1fr)', md: 'minmax(0,1fr) minmax(0,2fr)' },
        gap: { base: '3', md: '6' },
        alignItems: 'start',
        borderTopWidth: '1px',
        borderColor: 'border.hairline',
        paddingBlock: '5',
        '& fieldset': { minWidth: '0' },
      })}
      onSubmit={(event) => {
        event.preventDefault();

        if (!canSave) {
          return;
        }

        saving.mutate({
          ...(draft === null ? {} : { [role]: picked }),
          ...(isWindowTyped && tokens !== undefined ? { contextWindows: { [role]: tokens } } : {}),
        });
      }}
    >
      <div className={css({ display: 'grid', gap: '2', minWidth: '0' })}>
        <h3 className={css({ textStyle: 'panelTitle' })} id={headingID}>
          {props.label}
        </h3>
        <p className={pageStyles.muted}>
          {role === 'conversation'
            ? 'Agents use this unless you choose another model for an agent or a thread.'
            : 'This model writes the line that tells you what an agent is doing during a long reply. Choose Off to hide it.'}
        </p>
        {waiting === null ? null : <p role="alert">{waiting}</p>}
      </div>
      <div className={pageStyles.stack}>
        <fieldset disabled={saving.isPending} className={pageStyles.stack}>
          <ChoiceFields
            purpose={role === 'small' ? 'activity' : 'conversation'}
            current={current}
            none={props.none}
            onPick={(choice) => {
              setDraft({ choice });
            }}
            picked={picked}
            providers={models.providers}
          >
            {hasWindow ? (
              <TextField
                hint={limitHint}
                label="Most tokens in one request"
                inputMode="numeric"
                onChange={(event) => {
                  setWindowDraft(event.target.value);
                }}
                placeholder={String(most)}
                {...(isWindowTyped && tokens === undefined
                  ? { error: `Enter a whole number from 1 to ${formatCount(most)}.` }
                  : {})}
                type="text"
                value={windowDraft ?? (kept === null ? '' : String(kept))}
              />
            ) : null}
          </ChoiceFields>
        </fieldset>
        <div className={pageStyles.actions}>
          <Pressable size="small" kind="sky" disabled={!canSave} type="submit" label="Use it" />
          {isChanged ? (
            <Pressable
              kind="plain"
              size="small"
              label="Discard changes"
              disabled={saving.isPending}
              onClick={discard}
            />
          ) : null}
        </div>
        <PressWait press={saving.press} />
        {saving.isError ? (
          <p role="alert">{describePressError('The choice was not saved.', saving.error)}</p>
        ) : null}
      </div>
    </form>
  );
}

function formatCount(count: number): string {
  return count.toLocaleString('en');
}
