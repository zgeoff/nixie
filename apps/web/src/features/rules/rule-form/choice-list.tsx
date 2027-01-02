import { Empty, SearchField, TickGroup, TickRow } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { parseLines } from './parse-lines.ts';

interface Choice {
  // the line that the field takes
  readonly value: string;
  readonly label: ReactNode;
  readonly detail?: string | undefined;
  readonly group: string;

  // what a search looks in
  readonly words: readonly string[];
}

interface ChoiceListProps {
  readonly searchLabel: string;
  readonly emptyWords: string;
  readonly choices: readonly Choice[] | undefined;

  // the field that the ticks add a line to and take one from
  readonly lines: string;
  readonly onLines: (lines: string) => void;
}

// Ticks that write the lines of a field. A line that no choice offers stays as it was typed.
export function ChoiceList(props: ChoiceListProps): ReactNode {
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();
  const lines = parseLines(props.lines);

  const matches = props.choices?.filter((choice) =>
    choice.words.some((word) => word.toLowerCase().includes(query)),
  );

  return (
    <>
      <SearchField
        data-dialog-focus=""
        label={props.searchLabel}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && search !== '') {
            event.stopPropagation();
          }

          if (event.key === 'Enter') {
            event.preventDefault();
          }
        }}
        onSearch={setSearch}
        words={search}
      />
      {matches?.length === 0 ? <Empty isSearch>{props.emptyWords}</Empty> : null}
      {[...Map.groupBy(matches ?? [], (choice) => choice.group)].map(([group, choices]) => (
        <TickGroup key={group} legend={group}>
          {choices.map((choice) => (
            <TickRow
              detail={choice.detail}
              isTicked={lines.includes(choice.value)}
              key={choice.value}
              label={choice.label}
              onTick={(isTicked) => {
                const next = isTicked
                  ? [...lines, choice.value]
                  : lines.filter((line) => line !== choice.value);

                props.onLines(next.join('\n'));
              }}
            />
          ))}
        </TickGroup>
      ))}
    </>
  );
}
