import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
import { routeDataStaleTimeMs } from '../conversation/read-route-session';
import { useIsHydrated } from '../conversation/use-is-hydrated';
import { css } from '../styled-system/css';
import { useNixieClient } from '../utils/use-nixie-client';
import type { RuleConditionProps } from './rule-condition';
import { RuleCondition } from './rule-condition';
import { RuleSentence } from './rule-sentence';
import type { ResolvedRule } from './use-resolve-rule-conflict';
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

  // A list that failed to refresh may still hold a conflict that was just resolved.
  const conflicts = list.isError ? [] : (list.data ?? []);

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
                      resolver.resolve(
                        {
                          ruleID: conflict.ruleID,
                          changeID: conflict.changeID,
                          repoHash: conflict.repo?.ruleHash ?? null,
                        },
                        'nixie',
                      );
                    }}
                    type="button"
                  >
                    Keep nixie&apos;s rule
                  </button>
                  <button
                    disabled={resolver.isPending || !isHydrated}
                    name="keep-repo"
                    onClick={() => {
                      resolver.resolve(
                        {
                          ruleID: conflict.ruleID,
                          changeID: conflict.changeID,
                          repoHash: conflict.repo?.ruleHash ?? null,
                        },
                        'repo',
                      );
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
              <ResolvedRuleLine rule={rule} />
            </li>
          ))}
        </ul>
      )}
      {list.isError ? (
        <p role="alert">The rule conflicts did not load. Reload to try again.</p>
      ) : null}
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
        <div>
          <p>
            <RuleSentence sentence={props.version.sentence} />
          </p>
          {props.version.condition === undefined ? null : (
            <RuleCondition condition={props.version.condition} />
          )}
        </div>
      )}
    </div>
  );
}

interface ResolvedRuleLineProps {
  readonly rule: ResolvedRule;
}

function ResolvedRuleLine(props: ResolvedRuleLineProps): ReactNode {
  const rule = props.rule;

  return match(rule)
    .with({ kind: 'applies' }, (applies) => (
      <>
        <code>{applies.ruleID}</code> now reads: <RuleSentence sentence={applies.sentence} />
      </>
    ))
    .with({ kind: 'gone' }, (gone) => (
      <>
        <code>{gone.ruleID}</code> now reads: the rule is gone.
      </>
    ))
    .with({ kind: 'unread' }, (unread) => (
      <>
        <code>{unread.ruleID}</code> is settled. Its rule did not load, so reload to read it.
      </>
    ))
    .exhaustive();
}
