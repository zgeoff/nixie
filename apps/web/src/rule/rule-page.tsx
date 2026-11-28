import type { ReactNode } from 'react';
import { css } from '../styled-system/css';
import { RuleConflictList } from './rule-conflict-list';

export interface RulePageProps {
  readonly navigation?: ReactNode;
}

const layout = css({
  marginInline: 'auto',
  maxWidth: '3xl',
  paddingBlock: '4',
  paddingInline: '4',
});

const header = css({ alignItems: 'baseline', display: 'flex', justifyContent: 'space-between' });

// The rules page: the conflicts between nixie's rules and the repo's, each with its 2 choices.
export function RulePage(props: RulePageProps): ReactNode {
  return (
    <main className={layout}>
      <header className={header}>
        <h1 className={css({ fontSize: 'xl', fontWeight: 'bold' })}>Rules</h1>
        {props.navigation}
      </header>
      <RuleConflictList />
    </main>
  );
}
