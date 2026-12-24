import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ChoiceFields } from './choice-fields.tsx';
import { LEAST_WINDOW } from './constants.ts';
import { fieldStyles } from './field-styles.ts';
import { findShownModel } from './find-shown-model.ts';
import { parseWindow } from './parse-window.ts';
import type { ModelsRead, ShownChoice } from './types.ts';
import { useModelsChange } from './use-models-change.ts';

export interface RoleFormProps {
  readonly role: 'conversation' | 'task' | 'small';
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
  const windowHintID = useId();
  const current = models[role]?.choice ?? null;
  const waiting = models[role]?.waiting ?? null;

  // null follows what nixie has, until the user picks something else.
  const [draft, setDraft] = useState<Draft | null>(null);
  const [windowDraft, setWindowDraft] = useState<string | null>(null);

  const saving = useModelsChange('models.choose', models, () => {
    setDraft(null);
    setWindowDraft(null);
  });

  const picked = draft === null ? current : draft.choice;
  const found = picked === null ? null : findShownModel(models.providers, picked);

  // Tasks with no model of their own run on the conversation's.
  const runsOn = picked ?? (role === 'task' ? models.conversation.choice : null);

  const most =
    runsOn === null ? 0 : (findShownModel(models.providers, runsOn)?.model.contextWindow ?? 0);

  const kept = role === 'small' ? null : models.contextWindows[role];
  const tokens = windowDraft === null ? kept : parseWindow(windowDraft, most);
  const hasWindow = role !== 'small' && most > LEAST_WINDOW;

  // A number typed for another model counts for nothing once the field is gone.
  const isWindowTyped = hasWindow && windowDraft !== null;

  const isSwitch =
    role === 'conversation' &&
    current !== null &&
    found !== null &&
    found.provider.id !== current.provider;

  return (
    <form
      aria-labelledby={headingID}
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();

        saving.mutate({
          ...(draft === null ? {} : { [role]: picked }),
          ...(isWindowTyped && tokens !== undefined ? { contextWindows: { [role]: tokens } } : {}),
        });
      }}
    >
      <h3 id={headingID}>{props.label}</h3>
      {waiting === null ? null : <p role="alert">{waiting}</p>}
      <ChoiceFields
        current={current}
        none={props.none}
        onPick={(choice) => {
          setDraft({ choice });
        }}
        picked={picked}
        providers={models.providers}
      />
      {hasWindow ? (
        <div className={fieldStyles.group}>
          <label className={fieldStyles.label}>
            Most tokens in one request
            <input
              aria-describedby={windowHintID}
              className={fieldStyles.field}
              inputMode="numeric"
              onChange={(event) => {
                setWindowDraft(event.target.value);
              }}
              placeholder={String(most)}
              type="text"
              value={windowDraft ?? (kept === null ? '' : String(kept))}
            />
          </label>
          <p className={pageStyles.muted} id={windowHintID}>
            From {formatCount(LEAST_WINDOW)} to {formatCount(most)}, all that the model can hold.
            Leave it empty for all of it. With fewer, a summary comes sooner.
          </p>
        </div>
      ) : null}
      {isSwitch ? (
        <p role="note">
          The conversation goes on in a new transcript that opens with a summary of this one. The
          summary goes to {found.provider.name}.
        </p>
      ) : null}
      <button
        className={pageStyles.button}
        disabled={
          (draft === null && !isWindowTyped) ||
          (isWindowTyped && tokens === undefined) ||
          saving.isPending
        }
        type="submit"
      >
        Use it
      </button>
      <PressWait press={saving.press} />
      {saving.isError ? (
        <p role="alert">{describePressError('The choice was not saved.', saving.error)}</p>
      ) : null}
    </form>
  );
}

function formatCount(count: number): string {
  return count.toLocaleString('en');
}
