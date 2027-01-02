import { Dialog, ErrorNote, Note, Pressable } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { PressError } from '../../system/act/press-error.tsx';
import { readDone } from '../../system/act/read-done.ts';
import { usePress } from '../../system/act/use-press.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';

export function AddScreen(): ReactNode {
  const [isOpen, setOpen] = useState(false);

  return (
    <>
      <Pressable
        icon="add"
        kind="sky"
        size="medium"
        label="Add a screen"
        aria-haspopup="dialog"
        onClick={() => {
          setOpen(true);
        }}
      />
      {isOpen ? (
        <CodeDialog
          onClose={() => {
            setOpen(false);
          }}
        />
      ) : null}
    </>
  );
}

// Large enough to read from across the room, where the user types it.
const codeStyle = css({
  fontFamily: 'mono',
  fontSize: '2xl',
  fontWeight: 'bold',
  letterSpacing: '0.12em',
  overflowWrap: 'anywhere',
});

interface CodeDialogProps {
  readonly onClose: () => void;
}

// Gives the code that signs a wall screen in. Such a screen reaches nothing but its own page.
function CodeDialog(props: CodeDialogProps): ReactNode {
  const press = usePress('devices.issue-code', null, 'none');

  const issue = useMutation({
    mutationFn: async () => {
      const ended = await press.run({
        clientActionID: crypto.randomUUID(),
        sessionKind: 'screen',
      });

      return readDone(press.name, ended);
    },
    gcTime: 0,
  });

  const issued = issue.data?.kind === 'issued' ? issue.data : null;

  return (
    <Dialog
      closesOnOutsidePress={issued === null}
      footer={
        <>
          <Pressable
            kind="sky"
            size="medium"
            label="Get a code"
            disabled={issue.isPending}
            onClick={() => {
              issue.mutate();
            }}
          />
          <Pressable
            kind="plain"
            size="medium"
            label="Close"
            disabled={issue.isPending}
            onClick={props.onClose}
          />
        </>
      }
      heading="Add a screen"
      onDismiss={issue.isPending ? null : props.onClose}
      status={
        <>
          {issue.data?.kind === 'reused' ? (
            <ErrorNote>The code did not come. Ask again.</ErrorNote>
          ) : null}
          <PressError error={issue.error}>The code did not come.</PressError>
        </>
      }
    >
      <p>
        Open nixie on the wall display and type the code there. The display shows what nixie puts on
        it and takes taps. It opens nothing else of yours.
      </p>
      {issued === null ? null : (
        <div role="status">
          <p aria-label="Code" className={codeStyle}>
            {issued.code}
          </p>
          <Note>
            It works once, until <ShownTime atMs={issued.expiresAtMs} />.
          </Note>
        </div>
      )}
    </Dialog>
  );
}
