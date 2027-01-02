import { Empty, SearchField, Stack, TickGroup, TickRow } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { useState } from 'react';
import type { AccessChoice } from './types.ts';

interface AccessChecklistProps {
  readonly choices: readonly AccessChoice[];
  readonly label: string;
  readonly selected: readonly string[];
  readonly hasList: boolean;
  readonly onChange: (next: string) => void;
}

// A long list scrolls by itself, so the rest of the form stays close.
const scroller = css({
  maxHeight: 'min(39dvh, 21rem)',
  minWidth: '0',
  overflowY: 'auto',
  paddingInline: '2',
  scrollbarWidth: 'thin',
});

export function AccessChecklist(props: AccessChecklistProps): ReactNode {
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();

  const held = new Set(props.selected);
  const offered = new Map(props.choices.map((choice) => [choice.value, choice]));

  const extra = props.selected.filter((value) => !offered.has(value));

  const items: AccessChoice[] = [
    ...extra.map((value) => ({ value, label: value, group: 'Other selections' })),
    ...offered.values(),
  ];

  const groups = Map.groupBy(
    items.filter((item) =>
      [item.label, item.value, item.detail, item.group].some(
        (word) => word?.toLowerCase().includes(query) === true,
      ),
    ),
    (item) => item.group ?? 'Choices',
  );

  return (
    <Stack gap="tight">
      {props.hasList && (items.length > 0 || search !== '') ? (
        <SearchField
          label={props.label}
          words={search}
          onSearch={setSearch}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
            }

            if (event.key === 'Escape' && search !== '') {
              event.stopPropagation();
            }
          }}
        />
      ) : null}
      {props.hasList && groups.size === 0 ? (
        <Empty isSearch>{query === '' ? 'No choices available.' : 'No matches.'}</Empty>
      ) : null}
      {groups.size === 0 ? null : (
        <div className={scroller}>
          <Stack>
            {[...groups].map(([name, options]) => (
              <TickGroup
                hint={`${options.filter((item) => held.has(item.value)).length} of ${options.length} selected`}
                key={name}
                legend={name}
              >
                {options.map((item) => (
                  <TickRow
                    detail={item.detail}
                    isTicked={held.has(item.value)}
                    key={item.value}
                    label={item.label}
                    onTick={(checked) => {
                      const next = new Set(held);

                      if (checked) {
                        next.add(item.value);
                      } else {
                        next.delete(item.value);
                      }

                      props.onChange([...next].join('\n'));
                    }}
                  />
                ))}
              </TickGroup>
            ))}
          </Stack>
        </div>
      )}
    </Stack>
  );
}
