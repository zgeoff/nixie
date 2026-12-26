import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { MomentDraftConflict } from './moment-draft-conflict.tsx';
import type { MomentRead } from './types.ts';
import { useMomentChange } from './use-moment-change.ts';
import { useMomentDraft } from './use-moment-draft.ts';

export interface MomentNoteFormProps {
  readonly moment: MomentRead;
  readonly cancelLabel: string;
  readonly onSaved: () => void;
  readonly onCancel: () => void;
}

const longestNote = 4000;
const label = css({ display: 'flex', flexDirection: 'column', gap: '1' });

const field = css({
  backgroundColor: 'surface',
  borderColor: 'borderStrong',
  borderWidth: '1px',
  minHeight: '20',
  padding: '2',
});

export function MomentNoteForm(props: MomentNoteFormProps): ReactNode {
  const moment = props.moment;
  const draft = useMomentDraft(moment.note?.text ?? '');
  const change = useMomentChange('moments.note', moment, props.onSaved);
  const text = draft.value.trim();
  const isOutdated = draft.isOutdated && !change.isPending;

  return (
    <form
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();
        change.send({ momentID: moment.momentID, version: moment.version, text });
      }}
    >
      <label className={label}>
        Why this moment matters, in your words
        <textarea
          className={field}
          maxLength={longestNote}
          onChange={(event) => {
            draft.change(event.target.value);
          }}
          value={draft.value}
        />
      </label>
      {isOutdated ? (
        <MomentDraftConflict onKeepDraft={draft.keepDraft} onTakeLatest={draft.takeLatest} />
      ) : null}
      {change.failure === null ? null : <p role="alert">{change.failure}</p>}
      <PressWait press={change.press} />
      <div className={pageStyles.actions}>
        <button
          className={pageStyles.button}
          disabled={text === '' || isOutdated || change.isOff}
          type="submit"
        >
          Save the note
        </button>
        <button
          className={pageStyles.button}
          disabled={change.isPending}
          onClick={props.onCancel}
          type="button"
        >
          {props.cancelLabel}
        </button>
      </div>
    </form>
  );
}
