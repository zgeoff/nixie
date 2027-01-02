import type { ReactNode } from 'react';
import { useEffect, useRef } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { ConfirmationDialog } from '../../system/design/confirmation-dialog/confirmation-dialog.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { MomentDraftConflict } from './moment-draft-conflict.tsx';
import type { MomentRead } from './types.ts';
import { useMomentChange } from './use-moment-change.ts';
import { useMomentDraft } from './use-moment-draft.ts';

export interface MomentNoteFormProps {
  readonly moment: MomentRead;
  readonly cancelLabel: string;
  readonly dialogHeading?: string;
  readonly onSaved: () => void;
  readonly onCancel: () => void;
}

const longestNote = 4000;

export function MomentNoteForm(props: MomentNoteFormProps): ReactNode {
  const moment = props.moment;
  const draft = useMomentDraft(moment.note?.text ?? '');
  const change = useMomentChange('moments.note', moment, props.onSaved);
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    box.current?.focus();
  }, []);

  const text = draft.value.trim();
  const isOutdated = draft.isOutdated && !change.isPending;

  const form = (
    <form
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();

        if (text !== '' && !isOutdated && !change.isOff) {
          change.send({ momentID: moment.momentID, version: moment.version, text });
        }
      }}
    >
      <label className={pageStyles.field}>
        Why this moment matters, in your words
        <textarea
          ref={box}
          readOnly={change.isPending}
          placeholder="What do you want to remember about this?"
          className={css({
            minHeight: '8rem',
            resize: 'vertical',
            fontSize: '16px',
            lineHeight: '1.5',
            padding: '3',
            borderRadius: 'panelField',
            backgroundColor: 'bg.card',
          })}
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
        <Pressable
          kind="sky"
          size="medium"
          label="Save the note"
          disabled={text === '' || isOutdated || change.isOff}
          type="submit"
        />
        <Pressable
          kind="plain"
          size="medium"
          label={props.cancelLabel}
          disabled={change.isPending}
          onClick={props.onCancel}
        />
      </div>
    </form>
  );

  return props.dialogHeading === undefined ? (
    form
  ) : (
    <ConfirmationDialog
      heading={props.dialogHeading}
      size="form"
      onDismiss={change.isPending ? null : props.onCancel}
    >
      {form}
    </ConfirmationDialog>
  );
}
