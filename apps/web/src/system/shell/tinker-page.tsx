import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { SearchField } from '../design/search-field/search-field.tsx';
import { SlippedCard } from '../design/slipped-card/slipped-card.tsx';
import { useWebModules } from '../modules/use-web-modules.ts';
import { buildNavigation } from './build-navigation.ts';
import { pageStyles } from './page-styles.ts';

const group = css({
  paddingBlock: '1',
  paddingInline: '4',
});

const link = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  minHeight: '12',
  borderColor: 'border',
  '&:not(:last-child)': { borderBottomWidth: '1px' },
  _hover: { color: 'link' },
});

export function TinkerPage(): ReactNode {
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const links = buildNavigation(useWebModules(), '/tinker').current?.entries ?? [];

  const groups = Object.entries(
    Object.groupBy(
      links.filter((entry) =>
        [entry.label, entry.group, entry.source].some(
          (name) => name?.toLowerCase().includes(needle) === true,
        ),
      ),
      (entry) => entry.group ?? 'Other',
    ),
  );

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Tinker</h1>
      <SearchField label="Find a setting or service" words={query} onSearch={setQuery} />
      {groups.length === 0 ? <p role="status">No settings match your search.</p> : null}
      <div
        className={css({
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,18rem),1fr))',
          gap: '6',
          paddingInlineEnd: 'slipX',
          paddingBottom: 'slipY',
        })}
      >
        {groups.map(([name, entries]) => (
          <section key={name}>
            <h2
              className={css({
                textStyle: 'panelTitle',
                paddingInlineStart: '2',
                marginBlock: '2',
              })}
            >
              {name}
            </h2>
            <SlippedCard variant="panel">
              <div className={group}>
                {entries?.map((entry) => (
                  <Link key={entry.to} className={link} to={entry.to}>
                    {entry.label}
                    <svg
                      aria-hidden="true"
                      width="16"
                      height="16"
                      viewBox="0 0 16 16"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="m6 4 4 4-4 4" />
                    </svg>
                  </Link>
                ))}
              </div>
            </SlippedCard>
          </section>
        ))}
      </div>
    </main>
  );
}
