import {
  CodeBlock,
  CopyValue,
  Disclosure,
  Inline,
  Loading,
  Page,
  PageHeader,
  Stack,
} from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { BackLink } from '../../system/links/back-link.tsx';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { useNixieZone } from '../../system/utils/use-nixie-zone.ts';
import { collectRuleNames } from './collect-rule-names.ts';
import { RuleDecision } from './rule-decision.tsx';
import type { OpenedRule } from './rule-editor.tsx';
import { RuleEditor } from './rule-editor.tsx';
import { RuleFacts } from './rule-facts.tsx';
import { RuleHistory } from './rule-history.tsx';
import { RuleStateControls } from './rule-state-controls.tsx';
import { RuleWordsText } from './rule-words-text.tsx';
import type { ListedRule } from './types.ts';
import { useAgentChoices } from './use-agent-choices.ts';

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
  const choices = useAgentChoices();
  const listed = useQuery(buildOperationQuery(nixie, 'rules.list', { state: 'any' }));
  const [opened, setOpened] = useState<OpenedDraft | null>(null);
  const [isUnsaved, setUnsaved] = useState(false);
  const [forgotten, setForgotten] = useState<true | null>(null);
  const rules = listed.data ?? [];
  const rule = rules.find((candidate) => candidate.rule === props.rule);

  // A read that fails later keeps the last list, so the rule stays gone.
  const isGone = listed.data !== undefined && rule === undefined;

  // The form holds the rule's words, so it goes with the rule unless you changed something in it.
  if (isGone && opened !== null && !isUnsaved) {
    setOpened(null);
  }

  if (
    opened === null &&
    zone !== null &&
    choices.isSettled &&
    rule?.state === 'active' &&
    rule.body !== null
  ) {
    setOpened({ rule: rule.rule, version: rule.version, body: rule.body, zone });
  }

  const back = <BackLink to="/rules" label="Rules" />;

  if (forgotten !== null) {
    return (
      <Page>
        <PageHeader back={back} title="Rule" />
        <p role="status">The rule is forgotten.</p>
        <AfterForgetLines />
      </Page>
    );
  }

  return (
    <Page>
      {rule === undefined ? (
        <PageHeader back={back} title="Rule" />
      ) : (
        <PageHeader
          actions={
            <RuleStateControls
              onForgotten={() => {
                setForgotten(true);
              }}
              rule={rule}
            />
          }
          back={back}
          facts={
            <Inline>
              <RuleDecision rule={rule} />
              <span>
                Version {rule.version} · changed <ShownTime atMs={rule.atMs} />
              </span>
            </Inline>
          }
          title={rule.body?.name ?? `Rule ${rule.rule}`}
        />
      )}
      {listed.isPending ? <Loading>Loading the rule…</Loading> : null}
      <ReadProblem read={listed}>The rule did not load.</ReadProblem>
      {isGone && opened === null ? (
        <p role="alert">No rule has this ID. It may be forgotten.</p>
      ) : null}
      {rule === undefined ? null : <RuleView nowMs={nixie.now()} rule={rule} />}
      {opened === null && rule?.state === 'active' && rule.body !== null ? (
        <Loading>{zone === null ? 'Waiting for the time zone…' : 'Loading agents…'}</Loading>
      ) : null}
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
    </Page>
  );
}

interface RuleViewProps {
  readonly rule: ListedRule;
  readonly nowMs: number;
}

function RuleView(props: RuleViewProps): ReactNode {
  const rule = props.rule;

  return (
    <>
      {rule.words === null ? (
        <p>This rule would not open, so it can't be shown.</p>
      ) : (
        <RuleWordsText words={rule.words} effects={rule.body?.effects} />
      )}
      <RuleFacts nowMs={props.nowMs} rule={rule} />
      <Disclosure label="Details">
        <Stack>
          <CopyValue label="Rule ID" value={rule.rule} />
          {rule.body === null ? null : (
            <CodeBlock label="Rule as JSON">{JSON.stringify(rule.body, null, 2)}</CodeBlock>
          )}
        </Stack>
      </Disclosure>
    </>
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
