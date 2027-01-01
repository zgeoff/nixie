import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { BackLink } from '../../system/design/back-link/back-link.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { CodingConfirmation } from './coding-confirmation.tsx';
import { CodingLoadFailure } from './coding-load-failure.tsx';
import { CodingPressButton } from './coding-press-button.tsx';
import { CodingSessions } from './coding-sessions.tsx';
import { ConnectForm } from './connect-form.tsx';
import type { ConnectedService } from './types.ts';

export function CodingPage(): ReactNode {
  return (
    <main className={pageStyles.page}>
      <div className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading}>Coding</h1>
        <Link className={pageStyles.sectionLink} to="/coding-service">
          Coding service
        </Link>
      </div>
      <ServiceDetails canEdit={false} />
      <CodingSessions />
    </main>
  );
}

export function CodingServicePage(): ReactNode {
  return (
    <main className={pageStyles.page}>
      <div className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading}>Coding service</h1>
        <BackLink to="/coding" label="Coding" />
      </div>
      <p className={pageStyles.muted}>
        The assistant can start coding sessions in this service and follow them. They run outside
        nixie.
      </p>
      <ServiceDetails canEdit />
    </main>
  );
}

interface ServiceDetailsProps {
  readonly canEdit: boolean;
}

function ServiceDetails(props: ServiceDetailsProps): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'coding.read-service', {}));
  const service = read.data?.service ?? null;

  return (
    <>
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
      {read.isSuccess && service === null ? <p>No coding service is connected.</p> : null}
      {service === null ? null : <ServiceState service={service} canEdit={props.canEdit} />}
      {!props.canEdit || read.data === undefined ? null : (
        <ConnectForm key={service?.url ?? 'none'} service={service} />
      )}
    </>
  );
}

interface ServiceStateProps extends ServiceDetailsProps {
  readonly service: ConnectedService;
}

function ServiceState(props: ServiceStateProps): ReactNode {
  const service = props.service;

  if (!props.canEdit) {
    return service.keyRefused === null ? (
      <p className={pageStyles.muted}>Connected to {service.url}.</p>
    ) : (
      <p role="alert">
        The coding service refused its key. Update it in Coding service to resume sending messages.
      </p>
    );
  }

  return (
    <section className={pageStyles.stack} aria-label="The connected service">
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
