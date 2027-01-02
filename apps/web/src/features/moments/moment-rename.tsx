import { FormDialog, Pressable, TextField } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { ChangeStatus } from './change-status.tsx';
import { MomentDraftConflict } from './moment-draft-conflict.tsx';
import type { MomentPartProps } from './types.ts';
import { useMomentChange } from './use-moment-change.ts';
import { useMomentDraft } from './use-moment-draft.ts';

export function MomentRename(props: MomentPartProps): ReactNode {
  const [isEditing, setEditing] = useState(false);

  return (
    <>
      <Pressable
        kind="plain"
        size="small"
        label="Rename"
        onClick={() => {
          setEditing(true);
        }}
      />
      {isEditing ? (
        <TitleForm
          moment={props.moment}
          onClosed={() => {
            setEditing(false);
          }}
        />
      ) : null}
    </>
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
    <FormDialog
      canSubmit={title !== '' && !isOutdated && !change.isOff}
      heading="Rename this moment"
      isPending={change.isBusy}
      onClose={props.onClosed}
      onSubmit={() => {
        change.send({ momentID: moment.momentID, version: moment.version, title });
      }}
      status={<ChangeStatus change={change} />}
      submitLabel="Save the title"
    >
      <TextField
        data-dialog-focus=""
        label="Title"
        readOnly={change.isPending}
        placeholder="Give this moment a title"
        maxLength={longestTitle}
        onChange={(event) => {
          draft.change(event.target.value);
        }}
        onFocus={(event) => {
          event.target.select();
        }}
        value={draft.value}
      />
      {isOutdated ? (
        <MomentDraftConflict onKeepDraft={draft.keepDraft} onTakeLatest={draft.takeLatest} />
      ) : null}
    </FormDialog>
  );
}
