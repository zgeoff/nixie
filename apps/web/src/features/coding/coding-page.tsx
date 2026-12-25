import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { CodingConfirmation } from './coding-confirmation.tsx';
import { CodingLoadFailure } from './coding-load-failure.tsx';
import { CodingPressButton } from './coding-press-button.tsx';
import { ConnectForm } from './connect-form.tsx';
import type { ConnectedService } from './types.ts';

// The coding service: whether it is connected and takes its key, and the form that connects it.
export function CodingPage(): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'coding.read-service', {}));
  const service = read.data?.service ?? null;

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Coding</h1>
      <p className={pageStyles.muted}>
        The assistant can start coding sessions in this service and follow them. They run outside
        nixie. The ones that are open stand on the tasks page.
      </p>
      {read.isPending ? <p className={pageStyles.muted}>Loading the coding service…</p> : null}
      {read.isError ? (
        <CodingLoadFailure
          error={read.error}
          onRetry={() => {
            void read.refetch();
          }}
          sentence="The coding service did not load."
        />
      ) : null}
      {read.data?.canConnect === false ? (
        <p>This nixie has no way to reach a coding service.</p>
      ) : null}
      {read.isSuccess && read.data.canConnect && service === null ? (
        <p>No coding service is connected.</p>
      ) : null}
      {service === null ? null : <ServiceState service={service} />}
      {read.data?.canConnect === true ? (
        <ConnectForm key={service?.url ?? 'none'} service={service} />
      ) : null}
    </main>
  );
}

interface ServiceStateProps {
  readonly service: ConnectedService;
}

function ServiceState(props: ServiceStateProps): ReactNode {
  const service = props.service;

  return (
    <section aria-label="The connected service">
      <p>
        Connected to {service.url} as {service.principal}. nixie may use{' '}
        {service.targets.join(', ')}.
      </p>
      {service.keyRefused === null ? null : (
        <p role="alert">
          The service refused the key: {service.keyRefused}. Paste a new key. Until then, what nixie
          sends to a session waits.
        </p>
      )}
      <CodingConfirmation
        groupLabel="Disconnect the coding service"
        keepLabel="Keep it"
        label="Disconnect"
        question="Disconnect the coding service? nixie erases the key and lets each session go. The sessions keep running."
      >
        {(onDone) => (
          <CodingPressButton
            failure="It did not disconnect."
            input={{}}
            label="Disconnect it"
            onDone={onDone}
            operation="coding.disconnect"
            shown={service}
            shownBy="coding.read-service"
          />
        )}
      </CodingConfirmation>
    </section>
  );
}
