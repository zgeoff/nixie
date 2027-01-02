import {
  Empty,
  Inline,
  List,
  Loading,
  Page,
  PageHeader,
  PressableLink,
  SearchField,
  SearchToolbar,
  Section,
} from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { AddItem } from './add-item.tsx';
import { EntryRow } from './entry-row.tsx';
import { LockedSecrets } from './locked-secrets.tsx';
import { sortEntries } from './sort-entries.ts';
import type { VaultEntry, VaultGroup, VaultModuleOptions } from './types.ts';
import { VaultGroups } from './vault-groups.tsx';

const sections = [
  { href: '#vault-entries-heading', label: 'Entries' },
  { href: '#vault-groups-heading', label: 'Groups' },
  { href: '#locked-secrets-heading', label: 'Locked secrets' },
];

// The accounts and cards that nixie types for you, the groups they sit in, and your locks.
export function VaultPage(props: VaultModuleOptions): ReactNode {
  const nixie = useNixieClient();
  const vault = useQuery(buildOperationQuery(nixie, 'vault.read-entries', {}));
  const page = useRef<HTMLElement>(null);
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
    <Page ref={page}>
      <PageHeader
        actions={
          vault.data === undefined ? null : (
            <AddItem groups={vault.data.groups} takesCards={vault.data.takesCards} />
          )
        }
        title="Vault"
      />
      {vault.isPending ? <Loading>Loading the vault…</Loading> : null}
      <ReadProblem read={vault}>The vault did not load.</ReadProblem>
      {vault.data === undefined ? null : (
        <>
          <nav aria-label="Vault sections">
            <Inline gap="tight">
              {sections.map((section) => (
                <PressableLink
                  href={section.href}
                  key={section.href}
                  kind="quiet"
                  label={section.label}
                  size="medium"
                />
              ))}
            </Inline>
          </nav>
          <Entries
            entries={vault.data.entries}
            groups={vault.data.groups}
            takesCards={vault.data.takesCards}
          />
          <VaultGroups entries={vault.data.entries} groups={vault.data.groups} />
        </>
      )}
      {vault.isPending ? null : <LockedSecrets {...props} />}
    </Page>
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
    <Section
      detail={
        <span aria-live="polite">
          {query === ''
            ? props.entries.length
            : `${String(matches.size)} of ${String(props.entries.length)}`}
        </span>
      }
      id="vault-entries-heading"
      tabIndex={-1}
      title="Entries"
    >
      {props.entries.length === 0 ? (
        <Empty>The vault holds no entry yet.</Empty>
      ) : (
        <>
          <p>Tap your passkey each time you want to see a password or card.</p>
          <SearchToolbar
            isSticky
            search={
              <SearchField
                autoComplete="off"
                label="Find an entry"
                onSearch={setWords}
                placeholder="Label, site, user or group"
                spellCheck={false}
                words={words}
              />
            }
          />
          {matches.size === 0 ? <Empty isSearch>No entries match your search.</Empty> : null}
          <List aria-label="Entries">
            {sortEntries(props.entries).map((entry) => (
              <EntryRow
                entry={entry}
                groups={props.groups}
                hidden={!matches.has(entry)}
                key={entry.entryID}
                takesCards={props.takesCards}
              />
            ))}
          </List>
        </>
      )}
    </Section>
  );
}
