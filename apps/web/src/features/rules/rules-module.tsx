import type { AnyRoute } from '@tanstack/react-router';
import { createRoute, useParams } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import invariant from 'tiny-invariant';
import type { WebModule } from '../../system/modules/types.ts';
import { nameRuleSubject } from './name-rule-subject.ts';
import { NewRulePage } from './new-rule-page.tsx';
import { RulePage } from './rule-page.tsx';
import { RulesPage } from './rules-page.tsx';

export const rulesModule: WebModule = {
  name: 'rules',
  nav: [{ label: 'Rules', to: '/rules' }],
  needs: ['rules.list', 'rules.list-standing', 'rules.history'],
  routes: (root: AnyRoute) => [
    createRoute({ getParentRoute: () => root, path: '/rules', component: RulesPage }),
    createRoute({ getParentRoute: () => root, path: '/rules/new', component: NewRulePage }),
    createRoute({ getParentRoute: () => root, path: '/rules/$rule', component: RuleRoute }),
  ],
  watches: [
    {
      eventKindPrefix: 'rules.',
      operations: ['rules.list', 'rules.list-standing', 'rules.history'],
    },
  ],
  subjects: { types: ['rules.rule'], name: nameRuleSubject },
};

function RuleRoute(): ReactNode {
  const params: Record<string, string | undefined> = useParams({ strict: false });
  const rule = params['rule'];

  invariant(rule !== undefined, 'the rule route names a rule');

  return <RulePage key={rule} rule={rule} />;
}
