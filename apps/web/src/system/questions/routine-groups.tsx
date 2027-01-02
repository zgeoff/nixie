import { ListHeading, Stack } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import type { SubjectRef } from '../modules/types.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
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

export function RoutineGroups(props: RoutineGroupsProps): ReactNode {
  const modules = useWebModules();
  const groups = Map.groupBy(props.cards, (card) => pickQuestionGroup(modules, card.question));

  return props.cards.length === 0 ? null : (
    <div aria-label="No passkey needed" role="group">
      <Stack>
        <ListHeading title="No passkey needed" />
        {props.children}
        {[...groups].map(([group, cards]) => {
          const source =
            cards[0] === undefined ? null : pickQuestionSource(modules, cards[0].question);

          return (
            <Stack key={group}>
              {source === null ? null : <SourceHeading source={source} />}
              {cards.map((card) => props.renderCard(card))}
            </Stack>
          );
        })}
      </Stack>
    </div>
  );
}

interface SourceHeadingProps {
  readonly source: SubjectRef;
}

function SourceHeading(props: SourceHeadingProps): ReactNode {
  const name = formatSentenceStart(useSubjectNames([props.source]).join(''));

  return <ListHeading level={3} size="label" title={name} />;
}
