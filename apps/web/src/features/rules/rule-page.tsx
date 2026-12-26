import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { DAMAGED_MAY_LEAVE_QUOTES_TEXT } from '../../system/forget/constants.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { useNixieZone } from '../../system/utils/use-nixie-zone.ts';
import { collectRuleNames } from './collect-rule-names.ts';
import { formatRuling } from './format-ruling.ts';
import type { OpenedRule } from './rule-editor.tsx';
import { RuleEditor } from './rule-editor.tsx';
import { RuleFacts } from './rule-facts.tsx';
import { RuleHistory } from './rule-history.tsx';
import { RuleStateControls } from './rule-state-controls.tsx';
import { RuleWordsText } from './rule-words-text.tsx';
import type { ListedRule } from './types.ts';
import { useRuleName } from './use-rule-name.ts';

export interface RulePageProps {
  readonly rule: string;
}

interface OpenedDraft extends OpenedRule {
  readonly zone: string;
}

// One rule as it stands, its history, and an editor for a rule in force. The editor keeps a draft that
// you changed when the rule is retired or forgotten while you write.
export function RulePage(props: RulePageProps): ReactNode {
  const nixie = useNixieClient();
  const zone = useNixieZone();
  const listed = useQuery(buildOperationQuery(nixie, 'rules.list', { state: 'any' }));
  const [opened, setOpened] = useState<OpenedDraft | null>(null);
  const [isUnsaved, setUnsaved] = useState(false);
  const [forgotten, setForgotten] = useState<{ readonly mayLeaveQuotes: boolean } | null>(null);
  const rules = listed.data ?? [];
  const rule = rules.find((candidate) => candidate.rule === props.rule);

  // A read that fails later keeps the last list, so the rule stays gone.
  const isGone = listed.data !== undefined && rule === undefined;

  // The form holds the rule's words, so it goes with the rule unless you changed something in it.
  if (isGone && opened !== null && !isUnsaved) {
    setOpened(null);
  }

  if (opened === null && zone !== null && rule?.state === 'active' && rule.body !== null) {
    setOpened({ rule: rule.rule, version: rule.version, body: rule.body, zone });
  }

  if (forgotten !== null) {
    return (
      <main className={pageStyles.page}>
        <RulesLink />
        <p role="status">
          The rule is forgotten.
          {forgotten.mayLeaveQuotes ? ` ${DAMAGED_MAY_LEAVE_QUOTES_TEXT}` : ''}
        </p>
        <AfterForgetLines />
      </main>
    );
  }

  return (
    <main className={pageStyles.page}>
      <RulesLink />
      {listed.isPending ? <p className={pageStyles.muted}>Loading the rule…</p> : null}
      {listed.isError ? (
        <p role="alert">The rule did not load. {describeRequestError(listed.error)}</p>
      ) : null}
      {isGone && opened === null ? (
        <p role="alert">No rule has this ID. It may be forgotten.</p>
      ) : null}
      {rule === undefined ? null : (
        <RuleView
          nowMs={nixie.now()}
          onForgotten={(mayLeaveQuotes) => {
            setForgotten({ mayLeaveQuotes });
          }}
          rule={rule}
        />
      )}
      {opened === null ? null : (
        <RuleEditor
          blockedBy={listed.data === undefined ? null : describeBlock(rule)}
          names={collectRuleNames(rules)}
          onUnsaved={setUnsaved}
          opened={opened}
          zone={opened.zone}
        />
      )}
      {rule === undefined ? null : <RuleHistory rule={rule.rule} />}
    </main>
  );
}

function RulesLink(): ReactNode {
  return (
    <Link className={pageStyles.link} to="/rules">
      Rules
    </Link>
  );
}

interface RuleViewProps {
  readonly rule: ListedRule;
  readonly nowMs: number;
  readonly onForgotten: (mayLeaveQuotes: boolean) => void;
}

const code = css({ fontFamily: 'mono', fontSize: 'xs', whiteSpace: 'pre-wrap' });

function RuleView(props: RuleViewProps): ReactNode {
  const rule = props.rule;
  const name = useRuleName(rule);

  return (
    <article aria-label={name ?? rule.rule} className={pageStyles.stack}>
      <h1 className={pageStyles.heading}>{name ?? `Rule ${rule.rule}`}</h1>
      <p className={pageStyles.muted}>
        {rule.state === 'retired' ? 'Retired · ' : ''}
        {rule.body === null ? '' : `${formatRuling(rule.body.ruling)} · `}
        {rule.rule} · version {rule.version} · changed <ShownTime atMs={rule.atMs} />
      </p>
      {rule.words === null ? (
        <p className={pageStyles.muted}>This rule would not open, so it can't be shown.</p>
      ) : (
        <RuleWordsText words={rule.words} />
      )}
      <RuleFacts nowMs={props.nowMs} rule={rule} />
      {rule.body === null ? null : (
        <details>
          <summary className={css({ cursor: 'pointer', fontSize: 'sm' })}>Show it as JSON</summary>
          <pre className={code}>{JSON.stringify(rule.body, null, 2)}</pre>
        </details>
      )}
      <RuleStateControls onForgotten={props.onForgotten} rule={rule} />
    </article>
  );
}

function describeBlock(rule: ListedRule | undefined): string | null {
  if (rule === undefined) {
    return 'This rule was forgotten while you wrote, so your draft can not be saved to it. The draft stays here.';
  }

  return rule.state === 'retired'
    ? 'This rule is retired. Restore it to save your draft, which stays here.'
    : null;
}
