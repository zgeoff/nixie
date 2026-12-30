import { isRecord } from '@zgeoff/std';
import type { ReactNode } from 'react';
import { useState } from 'react';
import type { RuleEditorProps } from '../../system/modules/types.ts';
import { isOfferedRule } from '../../system/questions/is-offered-rule.ts';
import { isSameValue } from '../../system/utils/is-same-value.ts';
import { buildRuleBody } from './rule-form/build-rule-body.ts';
import { buildRuleDraft } from './rule-form/build-rule-draft.ts';
import { RuleForm } from './rule-form/rule-form.tsx';
import type { RuleDraft } from './rule-form/types.ts';
import { useAgentChoices } from './use-agent-choices.ts';
import type { AgentChoices } from './use-agent-choices.ts';
import { useBareSubjectType } from './use-bare-subject-type.ts';

// Edits the rule that a card suggests, in the same form as the Rules page.
export function SuggestedRuleEditor(props: RuleEditorProps): ReactNode {
  const choices = useAgentChoices();

  // The draft ticks the agents that the rule names, so it waits for them.
  return choices.isSettled ? <SuggestedRuleForm {...props} agents={choices.agents} /> : null;
}

function SuggestedRuleForm(props: RuleEditorProps & Pick<AgentChoices, 'agents'>): ReactNode {
  // the zone that the form opened in, because the end is written on its clock
  const [zone] = useState(props.zone);
  const bareType = useBareSubjectType();

  const [draft, setDraft] = useState(() => {
    const held = props.draft;

    if (held?.kind === 'invalid' && isRuleDraft(held.form)) {
      return held.form;
    }

    const rule = held?.kind === 'built' && isOfferedRule(held.value) ? held.value : props.rule;

    return buildRuleDraft(rule, zone, bareType, props.agents);
  });

  const built = buildRuleBody(draft, zone, bareType);

  return (
    <>
      <RuleForm
        agents={props.agents}
        draft={draft}
        isDisabled={props.isReadOnly}
        label={props.label}
        onDraft={(next) => {
          const changed = buildRuleBody(next, zone, bareType);

          setDraft(next);

          if (changed.kind === 'invalid') {
            props.onDraft({ ...changed, form: next });
          } else {
            const isSame = isSameValue(changed.body, props.rule);
            const draftNow = isSame ? null : { kind: 'built' as const, value: changed.body };

            props.onDraft(draftNow);
          }
        }}
        zone={zone}
      />
      {built.kind === 'invalid' ? <p role="alert">{built.message}</p> : null}
    </>
  );
}

// The card hands back what this form gave it, which only this form knows the shape of.
function isRuleDraft(form: unknown): form is RuleDraft {
  return isRecord(form) && typeof form['rest'] === 'string' && Array.isArray(form['checks']);
}
