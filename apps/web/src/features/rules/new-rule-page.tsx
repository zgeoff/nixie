import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { BackLink } from '../../system/design/back-link/back-link.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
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
    <main className={pageStyles.page}>
      <BackLink to="/rules" label="Rules" />
      <h1 className={pageStyles.heading}>New rule</h1>
      <p className={pageStyles.muted}>
        Choose what nixie should do, then try a sample action before you save.
      </p>
      {zone === null ? (
        <p role="status">Waiting for the time zone…</p>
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
    </main>
  );
}
