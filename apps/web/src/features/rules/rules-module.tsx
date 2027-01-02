import type { AnyRoute } from '@tanstack/react-router';
import { createRoute, useParams } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import invariant from 'tiny-invariant';
import type { WebModule } from '../../system/modules/types.ts';
import { nameRuleSubject } from './name-rule-subject.ts';
import { NewRulePage } from './new-rule-page.tsx';
import { RuleAdded } from './rule-added.tsx';
import type { PlaceSource } from './rule-form/rule-places-context.ts';
import { RulePlacesContext } from './rule-form/rule-places-context.ts';
import { RulePage } from './rule-page.tsx';
import { RulesPage } from './rules-page.tsx';
import { SuggestedRuleEditor } from './suggested-rule-editor.tsx';

const RULE_READS = ['rules.list', 'rules.list-standing', 'rules.history'] as const;

interface RuleSources {
  // the places that a rule's form offers to pick from
  readonly places?: PlaceSource;
}

export function buildRulesModule(sources: RuleSources): WebModule<'rules'> {
  const places = sources.places ?? null;

  const buildPage = (page: ReactNode) => (): ReactNode => (
    <RulePlacesContext value={places}>{page}</RulePlacesContext>
  );

  return {
    name: 'rules',
    nav: [{ label: 'Rules', to: '/rules' }],
    needs: ['rules.list', 'rules.list-standing', 'rules.history'],
    routes: (root: AnyRoute) => [
      createRoute({
        getParentRoute: () => root,
        path: '/rules',
        component: buildPage(<RulesPage />),
      }),
      createRoute({
        getParentRoute: () => root,
        path: '/rules/new',
        component: buildPage(<NewRulePage />),
      }),
      createRoute({
        getParentRoute: () => root,
        path: '/rules/$rule',
        component: buildPage(<RuleRoute />),
      }),
    ],
    watches: [
      { eventKindPrefix: 'rules.', operations: RULE_READS },
      { eventKindPrefix: 'events.erased', subjectPrefixes: ['rules.'], operations: RULE_READS },
    ],
    subjects: { types: ['rules.rule'], name: nameRuleSubject },
    readLaterTimes: (read) => read('rules.read-later-times', {}),
    ruleCardParts: {
      suggestOperation: 'rules.suggest',
      RuleEditor: SuggestedRuleEditor,
      RuleAdded,
    },
  };
}

// For a distribution that keeps no places.
export const rulesModule: WebModule<'rules'> = buildRulesModule({});

function RuleRoute(): ReactNode {
  const params: Record<string, string | undefined> = useParams({ strict: false });
  const rule = params['rule'];

  invariant(rule !== undefined, 'the rule route names a rule');

  return <RulePage key={rule} rule={rule} />;
}
