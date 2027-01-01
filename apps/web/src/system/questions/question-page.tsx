import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import { BackLink } from '../design/back-link/back-link.tsx';
import { Pressable } from '../design/pressable/pressable.tsx';
import { describeRequestError } from '../errors/describe-request-error.ts';
import { pageStyles } from '../shell/page-styles.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { isPutOff } from './is-put-off.ts';
import { QuestionCard } from './question-card.tsx';
import { useQuestionCards } from './use-question-cards.ts';

export interface QuestionPageProps {
  readonly questionID: string;
}

// One card by itself, whatever became of it.
export function QuestionPage(props: QuestionPageProps): ReactNode {
  const nixie = useNixieClient();
  const input = { questionID: props.questionID };
  const page = useQuestionCards(input);
  const [card] = page.cards;

  // a question that had closed before this page opened waits for nobody, so it's no card above
  const closed = useQuery(buildOperationQuery(nixie, 'kernel.questions', input)).data?.[0];

  return (
    <main className={pageStyles.page}>
      <BackLink to="/approvals" label="Approvals" />
      {!page.isRead && page.error === null ? (
        <p className={pageStyles.muted} aria-live="polite">
          Loading the action…
        </p>
      ) : null}
      {page.error === null ? null : (
        <div className={pageStyles.stack}>
          <p role="alert">The action did not load. {describeRequestError(page.error)}</p>
          <div>
            <Pressable kind="plain" size="small" label="Load it again" onClick={page.readAgain} />
          </div>
        </div>
      )}
      {card === undefined ? null : (
        <QuestionCard
          areNamesSettled={card.areNamesSettled}
          isPutOff={isPutOff(card.question, page.nowMs)}
          isRedrawDue={card.isRedrawAwaited}
          onBusy={page.onBusy}
          onSettled={page.onSettled}
          outcome={card.outcome}
          question={card.question}
        />
      )}
      {card === undefined && page.isRead && closed !== undefined ? (
        <QuestionCard
          areNamesSettled
          onSettled={page.onSettled}
          outcome={{ kind: 'gone' }}
          question={closed}
        />
      ) : null}
      {page.isRead && page.error === null && closed === undefined && card === undefined ? (
        <p role="alert">nixie has no action to approve with this ID.</p>
      ) : null}
    </main>
  );
}
