import { Loading, Notice, Page, PageHeader, Section } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { PressLink } from '../../system/links/press-link.ts';
import { NamedModels } from './named-models.tsx';
import { RequestCopies } from './request-copies.tsx';
import { RoleForm } from './role-form.tsx';
import { useAccountReads } from './use-account-reads.ts';

// Where the user chooses what runs on the accounts.
export function ModelsPage(): ReactNode {
  const read = useAccountReads();
  const models = read.data;

  const needsSetup =
    models !== undefined &&
    models.providers.every((provider) => provider.connect !== 'none') &&
    !models.connections.some((account) => account.state === 'connected');

  return (
    <Page>
      <PageHeader
        actions={
          <PressLink kind="plain" label="Model providers" size="medium" to="/model-providers" />
        }
        title="Models"
      />
      {read.isPending ? <Loading>Loading the models…</Loading> : null}
      <ReadProblem read={read}>The models did not load.</ReadProblem>
      {models === undefined ? null : (
        <>
          {models.issues.map((issue) => (
            <Notice key={issue} tone="yellow">
              {issue}
            </Notice>
          ))}
          {needsSetup ? (
            <Notice tone="pink">
              {models.providers.length === 0
                ? 'This nixie offers no model providers.'
                : 'No account is connected. Connect one under Model providers, then choose a model.'}
            </Notice>
          ) : null}
          <Section
            detail="Agents use a change from their next reply. On a plan, the prices are list prices."
            title="Default models"
          >
            <RoleForm label="Conversation" models={models} none={null} role="conversation" />
            <RoleForm label="Working updates" models={models} none="Off" role="small" />
          </Section>
          <NamedModels models={models} />
          {models.copies === null ? null : <RequestCopies copies={models.copies} />}
        </>
      )}
    </Page>
  );
}
