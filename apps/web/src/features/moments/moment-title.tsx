import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { ConfirmationDialog } from '../../system/design/confirmation-dialog/confirmation-dialog.tsx';
import { EditButton } from '../../system/design/edit-button/edit-button.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { MomentDraftConflict } from './moment-draft-conflict.tsx';
import type { MomentPartProps } from './types.ts';
import { useMomentChange } from './use-moment-change.ts';
import { useMomentDraft } from './use-moment-draft.ts';

export function MomentTitle(props: MomentPartProps): ReactNode {
  const moment = props.moment;
  const [isEditing, setEditing] = useState(false);

  return (
    <div
      className={css({
        display: 'flex',
        gap: '1',
        alignItems: 'flex-start',
        '& > div': { minWidth: '0' },
      })}
    >
      {isEditing ? (
        <TitleForm
          moment={moment}
          onClosed={() => {
            setEditing(false);
          }}
        />
      ) : null}
      <div>
        <h1 className={pageStyles.heading}>{moment.title}</h1>
        {moment.isTitleYours ? null : <span className={pageStyles.muted}>Title by nixie</span>}
      </div>
      <EditButton
        label="Rename"
        onClick={() => {
          setEditing(true);
        }}
      />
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
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);

  const title = draft.value.trim();
  const isOutdated = draft.isOutdated && !change.isPending;

  return (
    <ConfirmationDialog
      heading="Rename this moment"
      onDismiss={change.isPending ? null : props.onClosed}
    >
      <form
        aria-label="Rename this moment"
        className={pageStyles.stack}
        onSubmit={(event) => {
          event.preventDefault();

          if (title !== '' && !isOutdated && !change.isOff) {
            change.send({ momentID: moment.momentID, version: moment.version, title });
          }
        }}
      >
        <TextField
          ref={field}
          label="Title"
          readOnly={change.isPending}
          placeholder="Give this moment a title"
          maxLength={longestTitle}
          onChange={(event) => {
            draft.change(event.target.value);
          }}
          value={draft.value}
        />
        <div className={pageStyles.actions}>
          <Pressable
            kind="sky"
            size="medium"
            label="Save the title"
            disabled={title === '' || isOutdated || change.isOff}
            type="submit"
          />
          <Pressable
            kind="plain"
            size="medium"
            label="Cancel"
            disabled={change.isPending}
            onClick={props.onClosed}
          />
        </div>
        {isOutdated ? (
          <MomentDraftConflict onKeepDraft={draft.keepDraft} onTakeLatest={draft.takeLatest} />
        ) : null}
        {change.failure === null ? null : <p role="alert">{change.failure}</p>}
        <PressWait press={change.press} />
      </form>
    </ConfirmationDialog>
  );
}
