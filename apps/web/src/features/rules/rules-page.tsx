import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { SearchField } from '../../system/design/search-field/search-field.tsx';
import { SegmentedControl } from '../../system/design/segmented-control/segmented-control.tsx';
import { TickBox } from '../../system/design/tick-box/tick-box.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { collectMandateViews } from './collect-mandate-views.ts';
import { MandatesSection } from './mandates-section.tsx';
import { RuleSummary } from './rule-summary.tsx';
import { useNamedRules } from './use-rule-name.ts';

const decisions = [
  { value: 'all', label: 'All' },
  { value: 'allow', label: 'Allow' },
  { value: 'ask', label: 'Ask' },
  { value: 'deny', label: 'Refuse' },
] as const;

export function RulesPage(): ReactNode {
  const nixie = useNixieClient();
  const [isAll, setAll] = useState(false);
  const [search, setSearch] = useState('');
  const [decision, setDecision] = useState<(typeof decisions)[number]['value']>('all');
  const query = search.trim().toLowerCase();
  const state = isAll ? 'any' : 'active';
  const listed = useQuery(buildOperationQuery(nixie, 'rules.list', { state }));
  const standing = useQuery(buildOperationQuery(nixie, 'rules.list-standing', {}));
  const groups = collectMandateViews(standing.data?.mandates ?? [], listed.data ?? []);
  const rules = useNamedRules(groups.rest);

  const found = rules.filter((item) => {
    const rule = item.rule;

    return [
      item.name,
      rule.rule,
      rule.body?.name,
      rule.body?.note,
      rule.words?.words,
      rule.words?.condition?.words,
      rule.words?.condition?.note,
      ...(rule.body?.effects ?? []),
    ].some((part) => part?.toLowerCase().includes(query) === true);
  });

  const matching = found.filter(
    (item) => decision === 'all' || item.rule.body?.ruling === decision,
  );

  return (
    <main className={pageStyles.page}>
      <div className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading}>Rules</h1>
        <Link className={pageStyles.sectionLink} to="/rules/new">
          New rule
        </Link>
      </div>
      <p className={pageStyles.muted}>
        Choose when nixie can act, when to ask you first and when to refuse.
      </p>
      {standing.isError ? (
        <div className={pageStyles.actions} role="alert">
          <p>The mandates did not load. {describeRequestError(standing.error)}</p>
          <button
            className={pageStyles.button}
            type="button"
            onClick={() => {
              void standing.refetch();
            }}
          >
            Retry mandates
          </button>
        </div>
      ) : null}
      {standing.isPending ? <p role="status">Loading mandates…</p> : null}
      {standing.data === undefined ? null : (
        <MandatesSection groups={groups} isCurrent={standing.isSuccess} />
      )}
      <div className={pageStyles.rowHeader}>
        <h2 className={pageStyles.subheading}>Standing rules</h2>
        <label className={pageStyles.check}>
          <TickBox label="Show retired rules" isTicked={isAll} onTick={setAll} />
          Show retired rules
        </label>
      </div>
      {groups.rest.length === 0 && search === '' && decision === 'all' ? null : (
        <>
          <SearchField
            label="Search standing rules"
            placeholder="Find a name, action, note or rule ID"
            words={search}
            onSearch={setSearch}
          />
          <SegmentedControl
            label="Filter by decision"
            options={decisions.map((option) => {
              const count =
                option.value === 'all'
                  ? found.length
                  : found.filter((item) => item.rule.body?.ruling === option.value).length;

              return { value: option.value, label: `${option.label} ${String(count)}` };
            })}
            value={decision}
            onChange={setDecision}
          />
        </>
      )}
      {listed.isSuccess && groups.rest.length > 0 && matching.length === 0 ? (
        <p role="status">
          {decision === 'all'
            ? 'No standing rules match your search.'
            : 'No standing rules match these filters. Pick All to see other decisions.'}
        </p>
      ) : null}
      {listed.isPending ? (
        <p role="status" className={pageStyles.muted}>
          Loading the rules…
        </p>
      ) : null}
      {listed.isError ? (
        <p role="alert">
          The rules did not load. {describeRequestError(listed.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void listed.refetch();
            }}
            type="button"
          >
            Load them again
          </button>
        </p>
      ) : null}
      {listed.isSuccess && groups.rest.length === 0 ? (
        <div
          className={css({ backgroundColor: 'bg.slip', borderRadius: 'panel', padding: '16px' })}
        >
          <p>{isAll ? 'No standing rules.' : 'No active standing rules.'}</p>
          <p className={pageStyles.muted}>Write a rule and try a sample action before you save.</p>
        </div>
      ) : null}
      <ul aria-label="Rules" className={pageStyles.list}>
        {matching.map((item) => (
          <RuleSummary key={item.rule.rule} {...item} isSearching={query !== ''} />
        ))}
      </ul>
    </main>
  );
}
