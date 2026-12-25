import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { RuleEditor } from './rule-editor.tsx';
import { RuleHistory } from './rule-history.tsx';

export interface RulePageProps {
  readonly rule: string;
}

const body = css({ fontFamily: 'mono', fontSize: 'xs', whiteSpace: 'pre-wrap' });

// One rule as it stands, its history, and an editor for a rule in force.
export function RulePage(props: RulePageProps): ReactNode {
  const nixie = useNixieClient();
  const listed = useQuery(buildOperationQuery(nixie, 'rules.list', { state: 'any' }));
  const rules = listed.data ?? [];
  const rule = rules.find((candidate) => candidate.rule === props.rule);

  const names = new Map(
    rules.flatMap((candidate) =>
      candidate.body === null ? [] : [[candidate.rule, candidate.body.name] as const],
    ),
  );

  return (
    <main className={pageStyles.page}>
      <Link className={pageStyles.link} to="/rules">
        Rules
      </Link>
      {listed.isPending ? <p className={pageStyles.muted}>Loading the rule…</p> : null}
      {listed.isError ? (
        <p role="alert">The rule did not load. {describeRequestError(listed.error)}</p>
      ) : null}
      {listed.isSuccess && rule === undefined ? <p role="alert">No rule has this ID.</p> : null}
      {rule === undefined ? null : (
        <article aria-label={rule.body?.name ?? rule.rule} className={pageStyles.stack}>
          <h1 className={pageStyles.heading}>{rule.body?.name ?? `Rule ${rule.rule}`}</h1>
          <p className={pageStyles.muted}>
            {rule.state === 'retired' ? 'Retired · ' : ''}
            {rule.rule} · version {rule.version} · changed <ShownTime atMs={rule.atMs} />
          </p>
          {rule.issues.length === 0 ? null : <p role="alert">{rule.issues.join(' ')}</p>}
          {rule.body === null ? (
            <p className={pageStyles.muted}>This rule would not open, so it can't be shown.</p>
          ) : (
            <pre className={body}>{JSON.stringify(rule.body, null, 2)}</pre>
          )}
          {rule.state === 'active' && rule.body !== null ? (
            <RuleEditor body={rule.body} key={rule.rule} names={names} rule={rule} />
          ) : (
            <p className={pageStyles.muted}>Only a rule in force can be edited here.</p>
          )}
          <RuleHistory rule={rule.rule} />
        </article>
      )}
    </main>
  );
}
