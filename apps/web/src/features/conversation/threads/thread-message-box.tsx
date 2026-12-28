import type { ReactNode } from 'react';
import { useState } from 'react';
import { useCanListen } from '../../../system/modules/use-can-listen.ts';
import { THREAD_SUBJECT_TYPE } from '../../../system/subjects/constants.ts';
import { useUnsentMessages } from '../../../system/unsent/use-unsent-messages.ts';
import { Composer } from '../composer/composer.tsx';
import { EMPTY_DRAFT } from '../composer/constants.ts';
import type { Draft } from '../composer/types.ts';

export interface ThreadMessageBoxProps {
  readonly threadID: string;
  readonly onSend: () => void;
}

// The conversation's own message box, writing to one thread.
export function ThreadMessageBox(props: ThreadMessageBoxProps): ReactNode {
  const unsent = useUnsentMessages();
  const canListen = useCanListen();
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);

  return (
    <Composer
      canListen={canListen}
      draft={draft}
      onDraftChange={setDraft}
      onSend={(message) => {
        props.onSend();

        unsent.add({
          operation: 'conversation.send',
          about: { type: THREAD_SUBJECT_TYPE, id: props.threadID },
          ...message,
        });
      }}
    />
  );
}
