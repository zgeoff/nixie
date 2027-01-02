import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { Ground } from '../../system/design/ground/ground.tsx';
import { ListHeading } from '../../system/design/list-heading/list-heading.tsx';
import { SearchField } from '../../system/design/search-field/search-field.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { AddItem } from './add-item.tsx';
import { EntryRow } from './entry-row.tsx';
import { LockedSecrets } from './locked-secrets.tsx';
import type { VaultEntry, VaultGroup, VaultModuleOptions } from './types.ts';
import { VaultGroups } from './vault-groups.tsx';

const sections = css({
  backgroundColor: 'bg.page',
  '@media (min-width: 64rem) and (min-height: 32rem)': {
    position: 'sticky',
    top: '0',
    zIndex: 2,
  },
  '& > div:first-child': {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: '6px',
    paddingTop: '6px',
    '& > div': {
      display: 'flex',
      flexWrap: 'wrap',
      columnGap: '6px',
    },
  },
  '& a': {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: '44px',
    gap: '3px',
    paddingInline: { base: '7px', lg: '14px' },
    color: 'text',
    textStyle: 'menuGroup',
    borderTopRadius: '14px',
    _hover: { backgroundColor: 'bg.slip' },
    _focusVisible: { outline: '3px solid', outlineColor: 'border.focus', outlineOffset: '-3px' },
  },
});

const content = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '8',
  paddingBottom: '6',
  '& h2': { scrollMarginTop: '16px' },
  '@media (min-width: 64rem) and (min-height: 32rem)': {
    '& :is(h2, button, input, select, a)': { scrollMarginTop: '68px' },
  },
});

// The accounts and cards that nixie types for you, the groups they sit in, and your locks.
export function VaultPage(props: VaultModuleOptions): ReactNode {
  const nixie = useNixieClient();
  const vault = useQuery(buildOperationQuery(nixie, 'vault.read-entries', {}));
  const page = useRef<HTMLDivElement>(null);
  const hasVault = vault.data !== undefined;

  useEffect(() => {
    const target = globalThis.location.hash;

    const heading = [...(page.current?.querySelectorAll('h2[id]') ?? [])].find(
      (item) => `#${item.id}` === target,
    );

    if (heading instanceof HTMLElement) {
      heading.focus({ preventScroll: true });
      heading.scrollIntoView();
    }
  }, [hasVault, vault.isPending]);

  return (
    <main className={pageStyles.page}>
      <header className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading}>Vault</h1>
        {vault.data === undefined ? null : (
          <AddItem groups={vault.data.groups} takesCards={vault.data.takesCards} />
        )}
      </header>
      {vault.isPending ? <p className={pageStyles.muted}>Loading the vault…</p> : null}
      {vault.isError ? (
        <div className={pageStyles.stack}>
          <p role="alert">The vault did not load. {describeRequestError(vault.error)}</p>
          <button
            className={pageStyles.button}
            onClick={() => {
              void vault.refetch();
            }}
            type="button"
          >
            Load it again
          </button>
        </div>
      ) : null}
      {vault.data === undefined ? null : (
        <nav aria-label="Vault sections" className={sections}>
          <div>
            <div>
              <a href="#vault-entries-heading">Entries</a>
              <a href="#vault-groups-heading">Groups</a>
              <a href="#locked-secrets-heading">Locked secrets</a>
            </div>
          </div>
          <Ground />
        </nav>
      )}
      <div ref={page} className={content}>
        {vault.data === undefined ? null : (
          <>
            <Entries
              entries={vault.data.entries}
              groups={vault.data.groups}
              takesCards={vault.data.takesCards}
            />
            <VaultGroups entries={vault.data.entries} groups={vault.data.groups} />
          </>
        )}
        {vault.isPending ? null : <LockedSecrets {...props} />}
      </div>
    </main>
  );
}

interface EntriesProps {
  readonly entries: readonly VaultEntry[];
  readonly groups: readonly VaultGroup[];
  readonly takesCards: boolean;
}

function Entries(props: EntriesProps): ReactNode {
  const [words, setWords] = useState('');
  const query = words.trim().toLowerCase();

  const matches = new Set(
    props.entries.filter((entry) => {
      if (entry.isForgotten) {
        return `Forgotten entry ${entry.shortID ?? ''}`.toLowerCase().includes(query);
      }

      const group = props.groups.find((item) => item.groupID === entry.groupID);
      const sites = entry.kind === 'card' ? [] : entry.sites;

      return [entry.label, entry.username, ...sites, group?.name].some((field) =>
        (field ?? '').toLowerCase().includes(query),
      );
    }),
  );

  return (
    <section aria-labelledby="vault-entries-heading" className={pageStyles.stack}>
      <ListHeading
        title="Entries"
        id="vault-entries-heading"
        tabIndex={-1}
        detail={
          <span aria-live="polite">
            {query === ''
              ? props.entries.length
              : `${String(matches.size)} of ${String(props.entries.length)}`}
          </span>
        }
      />
      <p className={pageStyles.muted}>
        Tap your passkey each time you want to see a password or card.
      </p>
      {props.entries.length === 0 ? (
        <p className={pageStyles.muted}>The vault holds no entry yet.</p>
      ) : (
        <>
          <SearchField
            label="Find an entry"
            placeholder="Label, site, user or group"
            words={words}
            onSearch={setWords}
            autoComplete="off"
            spellCheck={false}
          />
          {matches.size === 0 ? <p>No entries match your search.</p> : null}
          <ul aria-label="Entries" className={pageStyles.list}>
            {props.entries.map((entry) => (
              <EntryRow
                entry={entry}
                groups={props.groups}
                hidden={!matches.has(entry)}
                key={entry.entryID}
                takesCards={props.takesCards}
              />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
