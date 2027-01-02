import { SettingRow, Switch } from '@heynixie/design-system';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import type { ReadNote } from './types.ts';

export interface NoteSystemSwitchProps {
  readonly note: ReadNote;
}

export function NoteSystemSwitch(props: NoteSystemSwitchProps): ReactNode {
  const note = props.note;
  const press = usePress('notebook.mark-system', note);
  const queryClient = useQueryClient();
  const isCatchingUp = useCatchingUp('notebook.read');

  const mark = useMutation({
    // the mark is on the note, whichever version the page shows
    mutationFn: (isSystem: boolean) =>
      runOperation(press, {
        items: [{ noteID: note.noteID, version: note.newestVersion }],
        isSystem,
      }),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('notebook.read') }),
  });

  return (
    <SettingRow
      control={(ids) => (
        <Switch
          aria-describedby={ids.describedBy}
          aria-labelledby={ids.labelledBy}
          disabled={isCatchingUp || mark.isPending}
          isOn={note.isSystem}
          onChange={(isSystem) => {
            mark.mutate(isSystem);
          }}
        />
      )}
      hint={
        note.version < note.newestVersion
          ? 'Sharing applies to every version, including the latest one.'
          : null
      }
      label="Share with all agents"
    >
      {mark.isPending || mark.isError ? (
        <>
          <PressWait press={press} />
          <PressError error={mark.error}>Sharing did not change.</PressError>
        </>
      ) : null}
    </SettingRow>
  );
}
