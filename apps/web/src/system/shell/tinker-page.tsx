import {
  List,
  ListHeading,
  Note,
  Page,
  PageHeader,
  Row,
  SearchField,
  SearchToolbar,
  SlippedCard,
  Stack,
} from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import { useWebModules } from '../modules/use-web-modules.ts';
import { buildNavigation } from './build-navigation.ts';

const groupsGrid = css({
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill,minmax(min(100%,18rem),1fr))',
  gap: '6',
  paddingInlineEnd: 'slipX',
  paddingBottom: 'slipY',
});

// the line under the last row would double the edge of the card
const groupCard = css({ paddingInline: '4', '& li:last-child': { borderBottomWidth: '0' } });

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
    <Page>
      <PageHeader title="Tinker" titleRef={title} />
      <SearchToolbar
        isSticky
        search={
          <Stack gap="tight">
            <SearchField
              label="Find a setting or service"
              words={query}
              onSearch={(value) => {
                setQuery(value);
                title.current?.scrollIntoView({ block: 'nearest' });
              }}
            />
            <Note role="status">{query.trim() === '' ? null : status}</Note>
          </Stack>
        }
      />
      <div className={groupsGrid}>
        {groups.map(([name, entries]) => (
          <Stack gap="tight" key={name}>
            <ListHeading size="group" title={name} />
            <SlippedCard variant="panel">
              <div className={groupCard}>
                <List aria-label={name} density="compact">
                  {entries?.map((entry) => (
                    <Row
                      key={entry.to}
                      linkArea="row"
                      title={<Link to={entry.to}>{entry.label}</Link>}
                    />
                  ))}
                </List>
              </div>
            </SlippedCard>
          </Stack>
        ))}
      </div>
    </Page>
  );
}
