import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { UnsentEntry } from '../../system/unsent/types.ts';
import { UnsentItem } from '../../system/unsent/unsent-item.tsx';
import { useUnsentMessages } from '../../system/unsent/use-unsent-messages.ts';
import { pickField } from '../../system/utils/pick-field.ts';
import { TASK_SUBJECT_TYPE } from './constants.ts';

export interface TaskMessageBoxProps {
  readonly taskID: string;
}

const box = css({
  backgroundColor: 'surface',
  borderColor: 'borderStrong',
  borderWidth: '1px',
  padding: '2',
  width: 'full',
});

// Writes to a task. The browser keeps a message that has not gone out, as it does for the conversation.
export function TaskMessageBox(props: TaskMessageBoxProps): ReactNode {
  const unsent = useUnsentMessages();
  const [text, setText] = useState('');

  const entries = unsent.entries.filter(
    (entry) => entry.message.operation === 'tasks.post' && entry.message.about?.id === props.taskID,
  );

  const shown = entries.filter((entry) => entry.state !== 'sent');

  const note = pickNote(
    entries.toSorted(
      (first, second) =>
        second.message.writtenAtMs - first.message.writtenAtMs ||
        second.message.order - first.message.order,
    )[0],
  );

  return (
    <form
      aria-label="Write to this task"
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();

        const trimmed = text.trim();

        if (trimmed !== '') {
          unsent.add({
            operation: 'tasks.post',
            about: { type: TASK_SUBJECT_TYPE, id: props.taskID },
            text: trimmed,
          });

          setText('');
        }
      }}
    >
      {shown.length === 0 ? null : (
        <ul aria-label="Not sent yet" className={pageStyles.list}>
          {shown.map((entry) => (
            <UnsentItem
              entry={entry}
              key={entry.message.clientActionID}
              onDiscard={unsent.discard}
              onSend={unsent.send}
            />
          ))}
        </ul>
      )}
      {note === null ? null : <p role="status">{note}</p>}
      <textarea
        aria-label="Message to the task"
        className={box}
        onChange={(event) => {
          setText(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }
        }}
        rows={3}
        value={text}
      />
      <button className={pageStyles.button} type="submit">
        Send
      </button>
    </form>
  );
}

// What nixie said of the last message it took, such as that the task reads it at its next start.
function pickNote(entry: UnsentEntry | undefined): string | null {
  if (entry?.state !== 'sent') {
    return null;
  }

  const note = pickField(entry.value, 'note');

  return typeof note === 'string' ? note : 'Sent.';
}
