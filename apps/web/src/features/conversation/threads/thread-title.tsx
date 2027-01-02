import { FormDialog, Pressable, TextField } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode, Ref } from 'react';
import { useEffect, useRef, useState } from 'react';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
import { PressError } from '../../../system/act/press-error.tsx';
import { PressWait } from '../../../system/act/press-wait.tsx';
import { readAgain } from '../../../system/act/read-again.ts';
import { runOperation } from '../../../system/act/run-operation.ts';
import { usePress } from '../../../system/act/use-press.ts';
import type { ThreadRead } from './types.ts';

const heading = css({
  textStyle: 'listTitle',
  _phone: { textStyle: 'listTitlePhone' },
  truncate: true,
  minWidth: '0',
  overflowWrap: 'anywhere',
});

interface ThreadTitleProps {
  readonly thread: ThreadRead['thread'];
  readonly headingRef: Ref<HTMLHeadingElement>;
}

export function ThreadTitle(props: ThreadTitleProps): ReactNode {
  const [isOpen, setOpen] = useState(false);

  return (
    <div
      className={css({
        display: 'flex',
        alignItems: 'center',
        minWidth: '0',
        '@media (max-width: 26rem)': { flex: '1 0 100%' },
      })}
    >
      <h1 ref={props.headingRef} className={heading} title={props.thread.subject}>
        {props.thread.subject}
      </h1>
      <Pressable
        aria-haspopup="dialog"
        aria-label="Rename thread"
        icon="edit"
        kind="quiet"
        onClick={() => {
          setOpen(true);
        }}
        shape="round"
        size="medium"
      />
      {isOpen ? (
        <RenameThread
          thread={props.thread}
          onClose={() => {
            setOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}

interface RenameThreadProps extends Pick<ThreadTitleProps, 'thread'> {
  readonly onClose: () => void;
}

function RenameThread(props: RenameThreadProps): ReactNode {
  const thread = props.thread;
  const field = useRef<HTMLInputElement>(null);
  const [edited, setDraft] = useState<string | null>(null);
  const draft = edited ?? thread.subject;
  const queryClient = useQueryClient();
  const press = usePress('conversation.rename-thread', thread.subject);

  useEffect(() => {
    field.current?.select();
  }, []);

  const rename = useMutation({
    mutationFn: (title: string) => runOperation(press, { threadID: thread.threadID, title }),
    onSuccess: async () => {
      await Promise.all([
        readAgain(queryClient, buildOperationKey('conversation.read-thread')),
        readAgain(queryClient, buildOperationKey('conversation.list')),
        readAgain(queryClient, buildOperationKey('conversation.find')),
      ]);

      props.onClose();
    },
  });

  const title = draft.trim();
  const error = describeTitleError(title);

  return (
    <FormDialog
      canSubmit={error === undefined}
      heading="Rename thread"
      isPending={rename.isPending}
      onClose={props.onClose}
      onSubmit={() => {
        rename.mutate(title);
      }}
      status={
        <>
          <PressError error={rename.error}>The title did not change.</PressError>
          <PressWait press={press} />
        </>
      }
      submitLabel="Save"
    >
      <TextField
        disabled={rename.isPending}
        error={error}
        hint="Up to 120 characters."
        label="Thread title"
        onChange={(event) => {
          setDraft(event.currentTarget.value);
        }}
        placeholder="Give this thread a name"
        ref={field}
        value={draft}
      />
    </FormDialog>
  );
}

function describeTitleError(title: string): string | undefined {
  if (title === '') {
    return 'Enter a title.';
  }

  if (title.length > 120) {
    return 'Keep the title to 120 characters or fewer.';
  }

  return /[\r\n\u2028\u2029]/u.test(title) ? 'Keep the title on one line.' : undefined;
}
