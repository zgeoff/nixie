import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { collectMandateViews } from './collect-mandate-views.ts';
import { MandatesSection } from './mandates-section.tsx';
import { RuleSummary } from './rule-summary.tsx';

// The rules that decide which actions run, ask or are refused, with the mandates above them.
export function RulesPage(): ReactNode {
  const nixie = useNixieClient();
  const [isAll, setAll] = useState(false);
  const state = isAll ? 'any' : 'active';
  const listed = useQuery(buildOperationQuery(nixie, 'rules.list', { state }));
  const standing = useQuery(buildOperationQuery(nixie, 'rules.list-standing', {}));
  const groups = collectMandateViews(standing.data?.mandates ?? [], listed.data ?? []);

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Rules</h1>
      {standing.isError ? (
        <p role="alert">The mandates did not load. {describeRequestError(standing.error)}</p>
      ) : null}
      {standing.data === undefined ? null : (
        <MandatesSection groups={groups} isCurrent={standing.isSuccess} />
      )}
      <div className={pageStyles.rowHeader}>
        <h2 className={pageStyles.subheading}>Standing rules</h2>
        <Link className={pageStyles.button} to="/rules/new">
          New rule
        </Link>
      </div>
      <label className={pageStyles.check}>
        <input
          checked={isAll}
          onChange={(event) => {
            setAll(event.target.checked);
          }}
          type="checkbox"
        />
        Show retired rules
      </label>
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
        <p className={pageStyles.muted}>No rule is in force.</p>
      ) : null}
      <ul aria-label="Rules" className={pageStyles.list}>
        {groups.rest.map((rule) => (
          <RuleSummary key={rule.rule} rule={rule} />
        ))}
      </ul>
    </main>
  );
}
