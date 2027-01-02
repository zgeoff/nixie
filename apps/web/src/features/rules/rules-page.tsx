import {
  Empty,
  List,
  Loading,
  Page,
  PageHeader,
  SearchForm,
  SearchToolbar,
  Section,
  SegmentedControl,
  TickRow,
} from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { buildSearchOptions } from '../../system/act/build-search-options.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { useKeptMatches } from '../../system/act/use-kept-matches.ts';
import { PressLink } from '../../system/links/press-link.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { collectMandateViews } from './collect-mandate-views.ts';
import { collectRuleNames } from './collect-rule-names.ts';
import { MandatesSection } from './mandates-section.tsx';
import { RuleSummary } from './rule-summary.tsx';

const decisions = [
  { value: 'all', label: 'All' },
  { value: 'allow', label: 'Allow' },
  { value: 'ask', label: 'Ask' },
  { value: 'deny', label: 'Refuse' },
] as const;

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function RulesPage(): ReactNode {
  const nixie = useNixieClient();
  const [isAll, setAll] = useState(false);
  const [search, setSearch] = useState('');
  const [decision, setDecision] = useState<(typeof decisions)[number]['value']>('all');
  const query = search.trim().toLowerCase();
  const state = isAll ? 'any' : 'active';

  // The rules stay while the retired ones are read in, or left out.
  const listed = useQuery({
    ...buildOperationQuery(nixie, 'rules.list', { state }),
    ...buildSearchOptions(),
  });

  const matches = useKeptMatches(listed) ?? [];
  const standing = useQuery(buildOperationQuery(nixie, 'rules.list-standing', {}));
  const groups = collectMandateViews(standing.data?.mandates ?? [], matches);

  const rules = groups.rest.toSorted((left, right) => {
    const aName = left.body?.name ?? `Rule ${left.rule}, which would not open`;
    const bName = right.body?.name ?? `Rule ${right.rule}, which would not open`;

    return byName.compare(aName, bName) || left.rule.localeCompare(right.rule);
  });

  const found = rules.filter((rule) =>
    [
      rule.rule,
      rule.body?.name,
      rule.body?.note,
      rule.words?.words,
      rule.words?.condition?.words,
      rule.words?.condition?.note,
      ...(rule.body?.effects ?? []),
    ].some((part) => part?.toLowerCase().includes(query) === true),
  );

  const matching = found.filter((rule) => decision === 'all' || rule.body?.ruling === decision);
  const isFiltered = search !== '' || decision !== 'all';
  const hasAnswer = listed.isSuccess && !listed.isPlaceholderData;

  return (
    <Page>
      <PageHeader
        actions={<PressLink icon="add" kind="sky" label="New rule" size="medium" to="/rules/new" />}
        title="Rules"
      />
      <ReadProblem read={standing}>The mandates did not load.</ReadProblem>
      {standing.isPending ? <Loading>Loading mandates…</Loading> : null}
      {standing.data === undefined ? null : (
        <MandatesSection
          groups={groups}
          isCurrent={standing.isSuccess}
          names={collectRuleNames(matches)}
        />
      )}
      <Section
        actions={<TickRow isTicked={isAll} label="Show retired rules" onTick={setAll} />}
        title="Standing rules"
      >
        {rules.length === 0 && !isFiltered ? null : (
          <SearchToolbar
            isSticky
            onClear={
              isFiltered
                ? () => {
                    setSearch('');
                    setDecision('all');
                  }
                : undefined
            }
            search={
              <SearchForm
                formLabel="Find standing rules"
                label="Search standing rules"
                onSearch={setSearch}
                onSubmit={() => {
                  setSearch(search.trim());
                }}
                placeholder="Find a name, action, note or rule ID"
                words={search}
              />
            }
          >
            <SegmentedControl
              label="Filter by decision"
              onChange={setDecision}
              options={decisions.map((option) => {
                const count =
                  option.value === 'all'
                    ? found.length
                    : found.filter((rule) => rule.body?.ruling === option.value).length;

                return { value: option.value, label: `${option.label} ${String(count)}` };
              })}
              value={decision}
            />
          </SearchToolbar>
        )}
        {listed.isPending || (listed.isPlaceholderData && rules.length === 0) ? (
          <Loading>Loading the rules…</Loading>
        ) : null}
        <ReadProblem read={listed} showsEarlier={listed.data === undefined && rules.length > 0}>
          The rules did not load.
        </ReadProblem>
        {hasAnswer && rules.length === 0 ? (
          <Empty>{isAll ? 'No standing rules.' : 'No active standing rules.'}</Empty>
        ) : null}
        {hasAnswer && rules.length > 0 && matching.length === 0 ? (
          <Empty isSearch>
            {decision === 'all'
              ? 'No standing rules match your search.'
              : 'No standing rules match these filters.'}
          </Empty>
        ) : null}
        {matching.length === 0 ? null : (
          <List aria-label="Rules">
            {matching.map((rule) => (
              <RuleSummary isSearching={query !== ''} key={rule.rule} rule={rule} />
            ))}
          </List>
        )}
      </Section>
    </Page>
  );
}
