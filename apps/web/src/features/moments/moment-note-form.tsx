import { FormDialog, TextArea } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import type { ReadProblemProps } from '../../system/act/read-problem.tsx';
import { ChangeStatus } from './change-status.tsx';
import { MomentDraftConflict } from './moment-draft-conflict.tsx';
import type { MomentPartProps } from './types.ts';
import { useMomentChange } from './use-moment-change.ts';
import { useMomentDraft } from './use-moment-draft.ts';

export interface MomentNoteFormProps extends MomentPartProps {
  // the read of the moment, which the form says failed, because it covers the page
  readonly read?: ReadProblemProps['read'];
  readonly onSaved: () => void;
  readonly onClose: () => void;
}

const longestNote = 4000;

export function MomentNoteForm(props: MomentNoteFormProps): ReactNode {
  const moment = props.moment;
  const draft = useMomentDraft(moment.note?.text ?? '');
  const change = useMomentChange('moments.note', moment, props.onSaved);
  const text = draft.value.trim();
  const isOutdated = draft.isOutdated && !change.isPending;

  return (
    <FormDialog
      canSubmit={text !== '' && !isOutdated && !change.isOff}
      heading="Your note"
      isPending={change.isBusy}
      onClose={props.onClose}
      onSubmit={() => {
        change.send({ momentID: moment.momentID, version: moment.version, text });
      }}
      status={
        <>
          <ChangeStatus change={change} />
          {props.read === undefined ? null : (
            <ReadProblem read={props.read}>The moment did not load.</ReadProblem>
          )}
        </>
      }
      submitLabel="Save the note"
    >
      <TextArea
        data-dialog-focus=""
        label="Why this moment matters, in your words"
        readOnly={change.isPending}
        placeholder="What do you want to remember about this?"
        rows={5}
        maxLength={longestNote}
        onChange={(event) => {
          draft.change(event.target.value);
        }}
        value={draft.value}
      />
      {isOutdated ? (
        <MomentDraftConflict onKeepDraft={draft.keepDraft} onTakeLatest={draft.takeLatest} />
      ) : null}
    </FormDialog>
  );
}
