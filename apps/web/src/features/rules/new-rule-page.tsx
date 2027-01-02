import { Loading, Page, PageHeader } from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { BackLink } from '../../system/links/back-link.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { useNixieZone } from '../../system/utils/use-nixie-zone.ts';
import { collectRuleNames } from './collect-rule-names.ts';
import { RuleEditor } from './rule-editor.tsx';

export function NewRulePage(): ReactNode {
  const nixie = useNixieClient();
  const navigate = useNavigate();
  const zone = useNixieZone();
  const listed = useQuery(buildOperationQuery(nixie, 'rules.list', { state: 'any' }));

  return (
    <Page>
      <PageHeader back={<BackLink to="/rules" label="Rules" />} title="New rule" />
      {zone === null ? (
        <Loading>Waiting for the time zone…</Loading>
      ) : (
        <RuleEditor
          blockedBy={null}
          names={collectRuleNames(listed.data ?? [])}
          onSaved={(rule) => {
            void navigate({ to: '/rules/$rule', params: { rule } });
          }}
          opened={null}
          zone={zone}
        />
      )}
    </Page>
  );
}
