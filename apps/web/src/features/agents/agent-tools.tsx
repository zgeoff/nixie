import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { Disclosure } from '../../system/design/disclosure/disclosure.tsx';
import { SearchField } from '../../system/design/search-field/search-field.tsx';
import { TickBox } from '../../system/design/tick-box/tick-box.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { parseToolNames } from './parse-tool-names.ts';

interface AgentToolsProps {
  readonly tools: readonly string[];
  readonly value: string | undefined;
  readonly onChange: (next: string) => void;
}

const choices = css({
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 15rem), 1fr))',
  columnGap: '3',
  paddingInline: '3',
  maxHeight: 'min(35dvh, 18rem)',
  overflowY: 'auto',
  overflowWrap: 'anywhere',
  textStyle: 'note',
  '& label': {
    display: 'flex',
    alignItems: 'center',
    cursor: 'pointer',
    minHeight: '11',
    gap: '3',
    paddingBlock: '2',
  },
});

export function AgentTools(props: AgentToolsProps): ReactNode {
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();
  const matches = props.tools.filter((tool) => tool.toLowerCase().includes(query));
  const selected = props.value === undefined ? null : new Set(parseToolNames(props.value));

  return (
    <Disclosure label="Tools on the first agent">
      <div className={css({ display: 'grid', gap: '2', paddingTop: '2', minWidth: '0' })}>
        <SearchField
          label="Find a tool"
          words={search}
          onSearch={setSearch}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
            }
          }}
        />
        {matches.length === 0 ? (
          <p className={pageStyles.muted}>No matching tools on the first agent.</p>
        ) : null}
        <div className={choices}>
          {matches.map((tool) =>
            selected === null ? (
              <span key={tool} className={css({ paddingBlock: '2' })}>
                {tool}
              </span>
            ) : (
              <label key={tool}>
                <TickBox
                  label={tool}
                  isTicked={selected.has(tool)}
                  onTick={(checked) => {
                    const next = new Set(selected);

                    if (checked) {
                      next.add(tool);
                    } else {
                      next.delete(tool);
                    }

                    props.onChange([...next].join('\n'));
                  }}
                />
                {tool}
              </label>
            ),
          )}
        </div>
      </div>
    </Disclosure>
  );
}
