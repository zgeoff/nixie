import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import type { SubjectRef } from '../modules/types.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { pageStyles } from '../shell/page-styles.ts';
import { useSubjectNames } from '../subjects/use-subject-names.ts';
import { formatSentenceStart } from '../utils/format-sentence-start.ts';
import { pickQuestionGroup } from './pick-question-group.ts';
import { pickQuestionSource } from './pick-question-source.ts';
import type { PageCard } from './use-question-cards.ts';

export interface RoutineGroupsProps {
  readonly children: ReactNode;
  readonly cards: readonly PageCard[];
  readonly renderCard: (card: PageCard) => ReactNode;
}

const column = css({ display: 'flex', flexDirection: 'column', gap: '3' });

export function RoutineGroups(props: RoutineGroupsProps): ReactNode {
  const modules = useWebModules();
  const groups = Map.groupBy(props.cards, (card) => pickQuestionGroup(modules, card.question));

  return props.cards.length === 0 ? null : (
    <div aria-label="No passkey needed" className={column} role="group">
      <h2 className={pageStyles.subheading}>No passkey needed</h2>
      {props.children}
      {[...groups].map(([group, cards]) => {
        const source =
          cards[0] === undefined ? null : pickQuestionSource(modules, cards[0].question);

        return (
          <div className={column} key={group}>
            {source === null ? null : (
              <h3 className={pageStyles.muted}>
                <SourceName source={source} />
              </h3>
            )}
            {cards.map((card) => props.renderCard(card))}
          </div>
        );
      })}
    </div>
  );
}

interface SourceNameProps {
  readonly source: SubjectRef;
}

function SourceName(props: SourceNameProps): ReactNode {
  return formatSentenceStart(useSubjectNames([props.source]).join(''));
}
