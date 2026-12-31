import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { useWebModules } from '../modules/use-web-modules.ts';
import { buildNavigation } from './build-navigation.ts';
import { pageStyles } from './page-styles.ts';

const group = css({
  backgroundColor: 'surface',
  borderRadius: '2xl',
  paddingInline: '4',
  marginTop: '2',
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

const search = css({
  backgroundColor: 'surface',
  color: 'text',
  paddingInline: '4',
  height: '12',
  borderRadius: '2xl',
  width: 'full',
  _placeholder: { color: 'textMuted' },
});

export function TinkerPage(): ReactNode {
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const links = buildNavigation(useWebModules(), '/tinker').current?.entries ?? [];

  const groups = Object.entries(
    Object.groupBy(
      links.filter((entry) =>
        [entry.label, entry.group].some((name) => name?.toLowerCase().includes(needle) === true),
      ),
      (entry) => entry.group ?? 'Other',
    ),
  );

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Tinker</h1>
      <input
        type="search"
        className={search}
        aria-label="Find a setting or service"
        placeholder="Find a setting or service"
        value={query}
        onChange={(event) => {
          setQuery(event.currentTarget.value);
        }}
      />
      {groups.length === 0 ? <p role="status">No settings match your search.</p> : null}
      {groups.map(([name, entries]) => (
        <section key={name}>
          <h2
            className={css({
              fontFamily: 'name',
              color: 'textMuted',
              fontSize: 'md',
              marginTop: '2',
            })}
          >
            {name}
          </h2>
          <div className={group}>
            {entries?.map((entry) => (
              <Link key={entry.to} className={link} to={entry.to}>
                {entry.label}
                <span aria-hidden="true">›</span>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </main>
  );
}
