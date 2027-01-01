import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { SearchField } from '../../system/design/search-field/search-field.tsx';
import { TickBox } from '../../system/design/tick-box/tick-box.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { collectMandateViews } from './collect-mandate-views.ts';
import { MandatesSection } from './mandates-section.tsx';
import { RuleSummary } from './rule-summary.tsx';
import { useNamedRules } from './use-rule-name.ts';

// The rules that decide which actions run, ask or are refused, with the mandates above them.
export function RulesPage(): ReactNode {
  const nixie = useNixieClient();
  const [isAll, setAll] = useState(false);
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();
  const state = isAll ? 'any' : 'active';
  const listed = useQuery(buildOperationQuery(nixie, 'rules.list', { state }));
  const standing = useQuery(buildOperationQuery(nixie, 'rules.list-standing', {}));
  const groups = collectMandateViews(standing.data?.mandates ?? [], listed.data ?? []);
  const rules = useNamedRules(groups.rest);

  const matching = rules.filter((item) => {
    const rule = item.rule;

    return [
      item.name,
      rule.rule,
      rule.body?.name,
      rule.words?.words,
      rule.words?.condition?.words,
      rule.words?.condition?.note,
      ...(rule.body?.effects ?? []),
    ].some((part) => part?.toLowerCase().includes(query) === true);
  });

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
        <p role="alert">The mandates did not load. {describeRequestError(standing.error)}</p>
      ) : null}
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
      {groups.rest.length === 0 && search === '' ? null : (
        <SearchField
          label="Search standing rules"
          placeholder="Find a name, action or rule ID"
          words={search}
          onSearch={setSearch}
        />
      )}
      {listed.isSuccess && groups.rest.length > 0 && matching.length === 0 ? (
        <p role="status">No standing rules match your search.</p>
      ) : null}
      {listed.isPending ? <p className={pageStyles.muted}>Loading the rules…</p> : null}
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
