import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { SystemSwitch } from '../../system/owners/system-switch.tsx';
import type { ReadNote } from './types.ts';

export interface NoteSystemSwitchProps {
  readonly note: ReadNote;
}

export function NoteSystemSwitch(props: NoteSystemSwitchProps): ReactNode {
  const note = props.note;
  const press = usePress('notebook.mark-system', note);
  const queryClient = useQueryClient();
  const isCatchingUp = useCatchingUp('notebook.read');

  return (
    <>
      <SystemSwitch
        change={async (isSystem) => {
          try {
            // the mark is on the note, whichever version the page shows
            await runOperation(press, {
              items: [{ noteID: note.noteID, version: note.newestVersion }],
              isSystem,
            });
          } finally {
            await queryClient.invalidateQueries({ queryKey: buildOperationKey('notebook.read') });
          }
        }}
        isDisabled={isCatchingUp}
        isSystem={note.isSystem}
      />
      <PressWait press={press} />
    </>
  );
}
