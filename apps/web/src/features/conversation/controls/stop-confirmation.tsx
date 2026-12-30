import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { css } from '../../../styled-system/css';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
import { runRead } from '../../../system/act/run-read.ts';
import type { Question } from '../../../system/questions/types.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';
import type { NixieClient } from '../../../system/types.ts';
import { pickField } from '../../../system/utils/pick-field.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import { readThreadActions } from '../turns/read-thread-actions.ts';
import { collectQueuedSendIDs } from './collect-queued-send-ids.ts';
import { formatStopPreview } from './format-stop-preview.ts';
import { isConversationAction } from './is-conversation-action.ts';

export interface StopConfirmationProps {
  readonly isPending: boolean;

  // gets the queued sends that the question listed
  readonly onConfirm: (sendIDs: readonly string[]) => void;
  readonly onKeep: () => void;
}

const group = css({ display: 'flex', flexDirection: 'column', gap: '2' });
const buttons = css({ display: 'flex', gap: '2' });

// Asks before a stop, and lists what it cancels and what has begun.
export function StopConfirmation(props: StopConfirmationProps): ReactNode {
  const nixie = useNixieClient();
  const [isChecking, setChecking] = useState(false);
  const dismissed = useRef(false);
  const client = useQueryClient();
  const queryKey = [...buildOperationKey('kernel.activity'), 'open'];

  const actions = useQuery({
    queryKey,

    queryFn: async () => {
      const open = await readThreadActions(nixie, { state: 'open' });

      const records = open.filter((record) =>
        isConversationAction(record, [CONVERSATION_THREAD_ID]),
      );

      const asked = new Set(
        records.filter((record) => record.result === 'asked').map((record) => record.id),
      );

      const questions =
        asked.size === 0 ? [] : await runRead(nixie, 'kernel.questions', { state: 'open' });

      const approvals: Question[] = [];

      for (const question of questions) {
        if (
          asked.has(question.actionID) &&
          question.reason.kind === 'ruling' &&
          question.reason.sendID === null
        ) {
          const held = await readHeldApproval(nixie, question);

          if (held) {
            approvals.push(question);
          }
        }
      }

      return { records, approvals };
    },
    gcTime: 0,
  });

  const records = actions.isError ? undefined : actions.data?.records;
  const approvals = actions.data?.approvals ?? [];

  const confirmStop = async (): Promise<void> => {
    setChecking(true);

    // Live catch-up can cancel the refetch and return the cached preview as a success.
    const before = client.getQueryState(queryKey)?.dataUpdateCount;

    const latest = await actions.refetch();

    const after = client.getQueryState(queryKey)?.dataUpdateCount;

    setChecking(false);

    if (
      dismissed.current ||
      !latest.isSuccess ||
      before === undefined ||
      after === undefined ||
      after <= before
    ) {
      return;
    }

    const sends = collectQueuedSendIDs(records ?? []);
    const added = collectQueuedSendIDs(latest.data.records).some((id) => !sends.includes(id));

    const newApproval = latest.data.approvals.some(
      (current) =>
        !approvals.some((old) => old.id === current.id && old.askedAtMs === current.askedAtMs),
    );

    if (!added && !newApproval) {
      props.onConfirm(collectQueuedSendIDs(latest.data.records));
    }
  };

  return (
    <div aria-label="Stop the conversation" className={group} role="group">
      {actions.isPending ? <p>Reading the actions the stop cancels…</p> : null}
      {actions.isError ? (
        <p>
          The actions the stop cancels did not load.{' '}
          <button
            onClick={() => {
              void actions.refetch();
            }}
            type="button"
          >
            Load them again
          </button>
        </p>
      ) : null}
      {records === undefined
        ? null
        : formatStopPreview(
            records,
            approvals.map((question) => question.operation),
          ).map((line) => <p key={line}>{line}</p>)}
      <div className={buttons}>
        <button
          className={pageStyles.button}
          disabled={props.isPending || isChecking || records === undefined}
          onClick={() => {
            void confirmStop();
          }}
          type="button"
        >
          Stop the conversation
        </button>
        <button
          className={pageStyles.button}
          disabled={props.isPending || (isChecking && !actions.isPaused)}
          onClick={() => {
            dismissed.current = true;

            props.onKeep();
          }}
          type="button"
        >
          Keep it running
        </button>
      </div>
    </div>
  );
}

// A held approval leaves its card open. Look up the answer to this question alone.
async function readHeldApproval(nixie: NixieClient, question: Question): Promise<boolean> {
  let beforeSeq: number | undefined;

  while (true) {
    const page = await runRead(nixie, 'kernel.activity', {
      about: { type: 'kernel.question', id: question.id },
      fromMs: question.askedAtMs,
      newestFirst: true,
      limit: 200,
      ...(beforeSeq === undefined ? {} : { beforeSeq }),
    });

    for (const answer of page.records) {
      if (answer.operation !== 'kernel.answer' || answer.result !== 'done') {
        continue;
      }

      const contents = await runRead(nixie, 'kernel.result', { actionID: answer.id });

      if (contents.result?.kind !== 'done') {
        continue;
      }

      const kind = pickField(contents.result.value, 'kind');

      if (kind === 'held' || kind === 'answered' || kind === 'later') {
        return kind === 'held';
      }
    }

    if (!page.hasMore || page.nextBeforeSeq === null) {
      return false;
    }

    beforeSeq = page.nextBeforeSeq;
  }
}
