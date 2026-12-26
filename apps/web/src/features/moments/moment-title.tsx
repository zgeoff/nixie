import type { ReactNode } from 'react';
import { useState } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { MomentDraftConflict } from './moment-draft-conflict.tsx';
import type { MomentPartProps } from './types.ts';
import { useMomentChange } from './use-moment-change.ts';
import { useMomentDraft } from './use-moment-draft.ts';

export function MomentTitle(props: MomentPartProps): ReactNode {
  const moment = props.moment;
  const [isEditing, setEditing] = useState(false);

  if (isEditing) {
    return (
      <TitleForm
        moment={moment}
        onClosed={() => {
          setEditing(false);
        }}
      />
    );
  }

  return (
    <div className={pageStyles.stack}>
      <h1 className={pageStyles.heading}>{moment.title}</h1>
      {moment.isTitleYours ? null : <span className={pageStyles.muted}>Title by nixie</span>}
      <button
        className={pageStyles.button}
        onClick={() => {
          setEditing(true);
        }}
        type="button"
      >
        Rename
      </button>
    </div>
  );
}

interface TitleFormProps extends MomentPartProps {
  readonly onClosed: () => void;
}

const longestTitle = 120;

function TitleForm(props: TitleFormProps): ReactNode {
  const moment = props.moment;
  const draft = useMomentDraft(moment.title);
  const change = useMomentChange('moments.edit', moment, props.onClosed);
  const title = draft.value.trim();
  const isOutdated = draft.isOutdated && !change.isPending;

  return (
    <form
      aria-label="Rename this moment"
      className={pageStyles.form}
      onSubmit={(event) => {
        event.preventDefault();
        change.send({ momentID: moment.momentID, version: moment.version, title });
      }}
    >
      <input
        aria-label="Title"
        maxLength={longestTitle}
        onChange={(event) => {
          draft.change(event.target.value);
        }}
        value={draft.value}
      />
      <button
        className={pageStyles.button}
        disabled={title === '' || isOutdated || change.isOff}
        type="submit"
      >
        Save the title
      </button>
      <button
        className={pageStyles.button}
        disabled={change.isPending}
        onClick={props.onClosed}
        type="button"
      >
        Cancel
      </button>
      {isOutdated ? (
        <MomentDraftConflict onKeepDraft={draft.keepDraft} onTakeLatest={draft.takeLatest} />
      ) : null}
      {change.failure === null ? null : <p role="alert">{change.failure}</p>}
      <PressWait press={change.press} />
    </form>
  );
}
