import {
  Badge,
  Empty,
  FactList,
  Inline,
  Loading,
  Notice,
  Page,
  PageHeader,
  Section,
} from '@heynixie/design-system';
import { hashKey, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { BackLink } from '../../system/links/back-link.tsx';
import { PressLink } from '../../system/links/press-link.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { CodingConfirmation } from './coding-confirmation.tsx';
import { CodingSessions } from './coding-sessions.tsx';
import { ConnectForm } from './connect-form.tsx';
import type { ConnectedService } from './types.ts';

export function CodingPage(): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'coding.read-service', {}));
  const service = read.data?.service;

  return (
    <Page>
      <PageHeader
        actions={
          <PressLink kind="plain" label="Coding service" size="medium" to="/coding-service" />
        }
        facts={service?.url}
        title="Coding"
      />
      <ReadProblem read={read}>The coding service did not load.</ReadProblem>
      {service === null ? <Empty>No coding service is connected.</Empty> : null}
      {service === null || service === undefined || service.keyRefused === null ? null : (
        <div role="alert">
          <Notice tone="pink">
            The coding service refused its key. Paste a new one in Coding service. Until then,
            messages to sessions wait.
          </Notice>
        </div>
      )}
      <CodingSessions />
    </Page>
  );
}

export function CodingServicePage(): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'coding.read-service', {}));
  const service = read.data?.service ?? null;
  const catchingUp = useCatchingUp('coding.read-service');
  const canChange = read.isSuccess && read.fetchStatus === 'idle' && !catchingUp;

  return (
    <Page>
      <PageHeader back={<BackLink label="Coding" to="/coding" />} title="Coding service" />
      {read.isPending ? <Loading>Loading the coding service…</Loading> : null}
      <ReadProblem read={read}>The coding service did not load.</ReadProblem>
      {service === null ? null : (
        <CurrentConnection canChange={canChange} key={hashKey([service])} service={service} />
      )}
      {read.data === undefined ? null : <ConnectForm isBlocked={!canChange} service={service} />}
    </Page>
  );
}

interface CurrentConnectionProps {
  readonly service: ConnectedService;
  readonly canChange: boolean;
}

function CurrentConnection(props: CurrentConnectionProps): ReactNode {
  const service = props.service;

  const facts = [
    { label: 'Service', value: service.url },
    { label: 'Signed in as', value: service.principal },
    {
      label: 'Machines',
      value: (
        <Inline gap="tight">
          {service.targets.map((target, index) => (
            <Badge key={target} tone="plain">
              {target}
              {index === 0 ? ' (default)' : null}
            </Badge>
          ))}
        </Inline>
      ),
    },
    { label: 'Agent', value: service.agent ?? 'Service default' },
    { label: 'Private range', value: service.within },
  ].filter((fact) => fact.value !== null);

  return (
    <Section
      actions={
        props.canChange ? (
          <CodingConfirmation
            confirmLabel="Disconnect it"
            failure="It did not disconnect."
            heading="Disconnect the coding service?"
            input={{}}
            keepLabel="Keep it"
            label="Disconnect"
            operation="coding.disconnect"
            question="nixie will erase its key and stop following these sessions. The sessions keep running."
            shown={service}
            shownBy="coding.read-service"
          />
        ) : null
      }
      title="Current connection"
    >
      {service.keyRefused === null ? null : (
        <div role="alert">
          <Notice tone="pink">
            The service refused the key: {service.keyRefused}. Paste a new key. Until then, messages
            to sessions wait.
          </Notice>
        </div>
      )}
      <FactList facts={facts} />
    </Section>
  );
}
