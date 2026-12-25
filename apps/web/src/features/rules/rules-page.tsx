import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';

// The rules that decide which actions run, ask or are refused, each with its version.
export function RulesPage(): ReactNode {
  const nixie = useNixieClient();
  const [isAll, setAll] = useState(false);
  const state = isAll ? 'any' : 'active';
  const listed = useQuery(buildOperationQuery(nixie, 'rules.list', { state }));
  const rules = listed.data ?? [];

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Rules</h1>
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
      {listed.isSuccess && rules.length === 0 ? (
        <p className={pageStyles.muted}>No rule is in force.</p>
      ) : null}
      <ul aria-label="Rules" className={pageStyles.list}>
        {rules.map((rule) => (
          <li className={pageStyles.row} key={rule.rule}>
            <Link className={pageStyles.link} params={{ rule: rule.rule }} to="/rules/$rule">
              {rule.body?.name ?? `Rule ${rule.rule}, which would not open`}
            </Link>
            <span className={pageStyles.muted}>
              {[
                rule.rule,
                rule.state === 'retired' ? 'Retired' : null,
                rule.body === null ? null : rule.body.ruling,
                `version ${String(rule.version)}`,
              ]
                .filter((part) => part !== null)
                .join(' · ')}
              {' · changed '}
              <ShownTime atMs={rule.atMs} />
            </span>
            {rule.issues.length === 0 ? null : (
              <span className={pageStyles.muted}>{rule.issues.join(' ')}</span>
            )}
          </li>
        ))}
      </ul>
    </main>
  );
}
