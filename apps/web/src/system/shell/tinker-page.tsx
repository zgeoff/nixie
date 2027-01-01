import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import { css, cx } from '../../styled-system/css';
import { SearchField } from '../design/search-field/search-field.tsx';
import { SlippedCard } from '../design/slipped-card/slipped-card.tsx';
import { useWebModules } from '../modules/use-web-modules.ts';
import { buildNavigation } from './build-navigation.ts';
import { pageStyles } from './page-styles.ts';

const search = css({
  position: 'sticky',
  top: '0',
  zIndex: '1',
  backgroundColor: 'canvas',
  paddingBlock: '2',
  marginBlock: '-2',
  '@media (max-height: 35rem)': { position: 'static' },
});

const group = css({
  listStyleType: 'none',
  paddingBlock: '1',
  paddingInline: '4',
  '& > li + li': { borderTopWidth: '1px', borderColor: 'border.hairline' },
});

const link = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '3',
  paddingBlock: '2',
  minHeight: '12',
  scrollMarginBlockStart: '7rem',
  textStyle: 'menuPlace',
  '& svg': { flexShrink: 0, color: 'text.muted' },
  _focusVisible: { outlineOffset: '0', borderRadius: 'md' },
  _hover: { color: 'link' },
});

export function TinkerPage(): ReactNode {
  const title = useRef<HTMLHeadingElement>(null);
  const [query, setQuery] = useState('');
  const words = query.trim().toLowerCase().split(/\s+/u);
  const links = buildNavigation(useWebModules(), '/tinker').current?.entries ?? [];

  const matches = links.filter((entry) => {
    const names = [entry.label, entry.group ?? 'Other', entry.source].join(' ').toLowerCase();

    return words.every((word) => names.includes(word));
  });

  const groups = Object.entries(Object.groupBy(matches, (entry) => entry.group ?? 'Other'));
  const count = matches.length === 1 ? '1 match' : `${String(matches.length)} matches`;

  const status =
    matches.length === 0 ? 'No settings match your search. Try a group or service name.' : count;

  return (
    <main className={pageStyles.page}>
      <h1 ref={title} className={cx(pageStyles.heading, css({ scrollMarginBlockStart: '6' }))}>
        Tinker
      </h1>
      <div className={search}>
        <SearchField
          label="Find a setting or service"
          words={query}
          onSearch={(value) => {
            setQuery(value);
            title.current?.scrollIntoView({ block: 'nearest' });
          }}
        />
        <p
          role="status"
          className={cx(pageStyles.muted, css({ '&:not(:empty)': { marginTop: '2' } }))}
        >
          {query.trim() === '' ? null : status}
        </p>
      </div>
      <div
        className={css({
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill,minmax(min(100%,18rem),1fr))',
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
              <ul aria-label={name} className={group}>
                {entries?.map((entry) => (
                  <li key={entry.to}>
                    <Link className={link} to={entry.to}>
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
                  </li>
                ))}
              </ul>
            </SlippedCard>
          </section>
        ))}
      </div>
    </main>
  );
}
