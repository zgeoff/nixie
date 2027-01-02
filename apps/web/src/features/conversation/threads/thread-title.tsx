import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode, Ref } from 'react';
import { useEffect, useRef, useState } from 'react';
import { css } from '../../../styled-system/css';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
import { PressWait } from '../../../system/act/press-wait.tsx';
import { readAgain } from '../../../system/act/read-again.ts';
import { runOperation } from '../../../system/act/run-operation.ts';
import { usePress } from '../../../system/act/use-press.ts';
import { ConfirmationDialog } from '../../../system/design/confirmation-dialog/confirmation-dialog.tsx';
import { Pressable } from '../../../system/design/pressable/pressable.tsx';
import { TextField } from '../../../system/design/text-field/text-field.tsx';
import { describePressError } from '../../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import type { ThreadRead } from './types.ts';

const heading = css({
  textStyle: 'listTitle',
  _phone: { textStyle: 'listTitlePhone' },
  truncate: true,
  minWidth: '0',
  overflowWrap: 'anywhere',
});

const pencil = css({
  display: 'grid',
  placeItems: 'center',
  cursor: 'pointer',
  flexShrink: '0',
  borderRadius: 'round',
  color: 'text.muted',
  width: '11',
  height: '11',
  _hover: { backgroundColor: 'bg.slip', color: 'text' },
});

interface ThreadTitleProps {
  readonly thread: ThreadRead['thread'];
  readonly headingRef: Ref<HTMLHeadingElement>;
}

export function ThreadTitle(props: ThreadTitleProps): ReactNode {
  const button = useRef<HTMLButtonElement>(null);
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
      <button
        ref={button}
        type="button"
        className={pencil}
        aria-label="Rename thread"
        aria-haspopup="dialog"
        title="Rename thread"
        onClick={() => {
          setOpen(true);
        }}
      >
        <svg
          aria-hidden="true"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        >
          <path d="M4 16 16.5 3.5a2.83 2.83 0 0 1 4 4L8 20l-5 1zM14 6l4 4" />
        </svg>
      </button>
      {isOpen ? (
        <RenameThread
          thread={props.thread}
          onClose={() => {
            setOpen(false);
            button.current?.focus();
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
    <ConfirmationDialog heading="Rename thread" onDismiss={rename.isPending ? null : props.onClose}>
      <form
        className={pageStyles.stack}
        onSubmit={(event) => {
          event.preventDefault();

          if (error === undefined && !rename.isPending) {
            rename.mutate(title);
          }
        }}
      >
        <TextField
          label="Thread title"
          ref={field}
          value={draft}
          placeholder="Give this thread a name"
          disabled={rename.isPending}
          onChange={(event) => {
            setDraft(event.currentTarget.value);
          }}
          hint="Choose a name you can find later. Up to 120 characters."
          {...(error === undefined ? {} : { error })}
        />
        {rename.isError ? (
          <p role="alert">{describePressError('The title did not change.', rename.error)}</p>
        ) : null}
        <PressWait press={press} />
        <div
          className={css({
            display: 'flex',
            gap: '3',
            justifyContent: 'flex-end',
            flexWrap: 'wrap',
          })}
        >
          <Pressable
            type="button"
            kind="plain"
            label="Cancel"
            size="small"
            disabled={rename.isPending}
            onClick={props.onClose}
          />
          <Pressable
            type="submit"
            kind="sky"
            label="Save"
            size="small"
            disabled={error !== undefined || rename.isPending}
          />
        </div>
      </form>
    </ConfirmationDialog>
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
