import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { routeDataStaleTimeMs } from '../conversation/read-route-session';
import { useIsHydrated } from '../conversation/use-is-hydrated';
import { css } from '../styled-system/css';
import { useNixieClient } from '../utils/use-nixie-client';
import type { RuleConditionProps } from './rule-condition';
import { RuleCondition } from './rule-condition';
import { RuleSentence } from './rule-sentence';
import { useResolveRuleConflict } from './use-resolve-rule-conflict';

const conflictBox = css({
  borderBottomWidth: '1px',
  display: 'flex',
  flexDirection: 'column',
  gap: '2',
  paddingBlock: '2',
});

const versions = css({ display: 'grid', gap: '4', gridTemplateColumns: '1fr 1fr' });
const heading = css({ fontSize: 'lg', fontWeight: 'bold', marginTop: '4' });
const buttons = css({ display: 'flex', gap: '2' });

// Each conflict between a rule that nixie changed and the repo's version of it, with the 2 ways to
// settle it. It shows nothing while no rule is in conflict and none was just settled.
export function RuleConflictList(): ReactNode {
  const nixie = useNixieClient();
  const resolver = useResolveRuleConflict();
  const isHydrated = useIsHydrated();

  const list = useQuery({
    ...nixie.queryUtils.rules.listConflicts.queryOptions(),
    staleTime: routeDataStaleTimeMs,
  });

  if (list.isError) {
    return <p role="alert">The rule conflicts did not load. Reload to try again.</p>;
  }

  const conflicts = list.data ?? [];

  return (
    <>
      {conflicts.length === 0 ? null : (
        <section aria-label="Rule conflicts">
          <h2 className={heading}>Conflicts</h2>
          <p>
            The repo changed a rule that nixie also changed. Nixie keeps its own version until you
            choose.
          </p>
          <ul>
            {conflicts.map((conflict) => (
              <li aria-label={conflict.ruleID} className={conflictBox} key={conflict.ruleID}>
                <code>{conflict.ruleID}</code>
                <div className={versions}>
                  <VersionBox title="Nixie's rule" version={conflict.nixie} />
                  <VersionBox title="The repo's rule" version={conflict.repo} />
                </div>
                <div className={buttons}>
                  <button
                    disabled={resolver.isPending || !isHydrated}
                    name="keep-nixie"
                    onClick={() => {
                      resolver.resolve(conflict.ruleID, 'nixie');
                    }}
                    type="button"
                  >
                    Keep nixie&apos;s rule
                  </button>
                  <button
                    disabled={resolver.isPending || !isHydrated}
                    name="keep-repo"
                    onClick={() => {
                      resolver.resolve(conflict.ruleID, 'repo');
                    }}
                    type="button"
                  >
                    Keep the repo&apos;s rule
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {resolver.resolved.length === 0 ? null : (
        <ul aria-label="Resolved conflicts">
          {resolver.resolved.map((rule) => (
            <li key={rule.ruleID}>
              <code>{rule.ruleID}</code> now reads:{' '}
              {rule.sentence === null ? (
                'the rule is gone.'
              ) : (
                <RuleSentence sentence={rule.sentence} />
              )}
            </li>
          ))}
        </ul>
      )}
      {resolver.message === null ? null : <p role="alert">{resolver.message}</p>}
    </>
  );
}

interface Version {
  readonly sentence: string;
  readonly condition?: RuleConditionProps['condition'] | undefined;
}

const label = css({ fontSize: 'sm', fontWeight: 'semibold' });

interface VersionBoxProps {
  readonly title: string;
  readonly version: Version | null;
}

function VersionBox(props: VersionBoxProps): ReactNode {
  return (
    <div aria-label={props.title}>
      <div className={label}>{props.title}</div>
      {props.version === null ? (
        <p>The rule is removed.</p>
      ) : (
        <p>
          <RuleSentence sentence={props.version.sentence} />
          {props.version.condition === undefined ? null : (
            <RuleCondition condition={props.version.condition} />
          )}
        </p>
      )}
    </div>
  );
}
