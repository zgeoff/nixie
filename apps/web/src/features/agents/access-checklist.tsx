import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { SearchField } from '../../system/design/search-field/search-field.tsx';
import { TickBox } from '../../system/design/tick-box/tick-box.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { AccessChoice } from './types.ts';

interface AccessChecklistProps {
  readonly choices: readonly AccessChoice[];
  readonly label: string;
  readonly selected: readonly string[];
  readonly hasList: boolean;
  readonly onChange: (next: string) => void;
}

const choices = css({
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr)',
  gap: '2',
  maxHeight: 'min(39dvh, 21rem)',
  paddingInline: '2',
  minWidth: '0',
  overflowY: 'auto',
  scrollbarWidth: 'thin',
  overflowWrap: 'anywhere',
  textStyle: 'note',
  '& h4': {
    textStyle: 'noteStrong',
    display: 'flex',
    alignItems: 'center',
    gap: '2',
    paddingBlock: '1',
    borderBottomWidth: '1px',
    borderColor: 'border.hairline',
    _after: {
      content: 'attr(data-total)',
      textStyle: 'note',
      color: 'text.muted',
      marginInlineStart: 'auto',
    },
  },
  '& label': {
    display: 'flex',
    alignItems: 'center',
    cursor: 'pointer',
    minHeight: '11',
    gap: '3',
    paddingBlock: '2',
    borderRadius: 'block',
    _hover: { backgroundColor: 'bg.slip' },
  },
});

const grouped = css({
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 14rem), 1fr))',
  columnGap: '3',
  minWidth: '0',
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
    (item) => item.group ?? '',
  );

  return (
    <div className={css({ display: 'grid', gap: '2', minWidth: '0' })}>
      {props.hasList && (items.length > 0 || search !== '') ? (
        <SearchField
          label={props.label}
          placeholder={props.label}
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
        <p className={pageStyles.muted}>{query === '' ? 'No choices available.' : 'No matches.'}</p>
      ) : null}
      {groups.size === 0 ? null : (
        <div className={choices}>
          {[...groups].map(([name, options]) => {
            const count = options.filter((item) => held.has(item.value)).length;

            return (
              <div key={name}>
                {name === '' ? null : <h4 data-total={`${count} / ${options.length}`}>{name}</h4>}
                <div className={grouped}>
                  {options.map((item) => (
                    <label key={item.value}>
                      <TickBox
                        label={item.label}
                        isTicked={held.has(item.value)}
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
                      <span>
                        {item.label}
                        {item.detail === undefined ? null : (
                          <span
                            className={css({
                              display: 'block',
                              color: 'text.muted',
                              textStyle: 'note',
                            })}
                          >
                            {item.detail}
                          </span>
                        )}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
