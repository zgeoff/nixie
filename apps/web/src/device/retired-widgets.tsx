import type { ContractInputs } from '@heynixie/contract';
import { ORPCError } from '@orpc/client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ignoreRejection } from '@zgeoff/std';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { css } from '../styled-system/css';
import { useNixieClient } from '../utils/use-nixie-client';

type Confirmation = ContractInputs['devices']['forgetWidget'];

const section = css({ display: 'grid', gap: '3', marginBlockStart: '4', overflowWrap: 'anywhere' });

const row = css({
  alignItems: 'baseline',
  display: 'flex',
  justifyContent: 'space-between',
  gap: '2',
  flexWrap: 'wrap',
  paddingBlock: '2',
});

const prompt = css({
  display: 'grid',
  gap: '2',
  borderColor: 'borderStrong',
  borderWidth: '1px',
  borderRadius: 'md',
  padding: '3',
});

const buttons = css({ display: 'flex', gap: '2', flexWrap: 'wrap' });

export function RetiredWidgets(): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const devices = nixie.queryUtils.devices;
  const list = useQuery(devices.listRetiredWidgets.queryOptions());
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);

  const refresh = async () => {
    setConfirmation(null);

    await queryClient.invalidateQueries({ queryKey: devices.listRetiredWidgets.key() });
  };

  const forget = useMutation(
    devices.forgetWidget.mutationOptions({
      onSuccess: refresh,
      onError: async (error) => {
        if (error instanceof ORPCError && error.code === 'STALE') {
          await refresh();
        }
      },
    }),
  );

  if (list.isPending) {
    return null;
  }

  if (list.isError) {
    return (
      <p role="alert">
        Retired projects did not load.{' '}
        <button
          type="button"
          onClick={() => {
            ignoreRejection(list.refetch(), 'the query keeps its own error');
          }}
        >
          Try again
        </button>
      </p>
    );
  }

  const widgets = list.data.widgets;

  if (widgets.length === 0 && !confirmation && forget.isIdle) {
    return null;
  }

  const preview = confirmation?.preview;

  return (
    <section aria-label="Retired projects" className={section}>
      <h2 className={css({ fontSize: 'lg', fontWeight: 'bold' })}>Retired projects</h2>
      {forget.isSuccess && <p role="status">Project erasure started.</p>}
      {forget.isError && (
        <p role="alert">
          {forget.error instanceof ORPCError && forget.error.code === 'STALE'
            ? 'The project or its instances changed. Check the list again.'
            : 'Could not confirm erasure. Try again.'}
        </p>
      )}
      {confirmation && preview ? (
        <div className={prompt} role="group" aria-label="Forget project">
          <h3 className={css({ fontWeight: 'semibold' })}>
            Forget {preview.name} ({preview.widget})?
          </h3>
          <p>
            You will permanently lose every project revision, its saved previews and the inputs for
            its retired instances. Copies exported outside nixie remain.
          </p>
          {preview.instances.length > 0 ? (
            <>
              <p>These retired instances will disappear.</p>
              <ul aria-label="Retired instances">
                {preview.instances.map((item) => (
                  <li key={item.instance}>
                    {item.name} ({item.instance})
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p>This project has no retired instances.</p>
          )}
          <div className={buttons}>
            <button
              type="button"
              disabled={forget.isPending}
              onClick={() => {
                setConfirmation(null);

                forget.reset();
              }}
            >
              Keep project
            </button>
            <button
              type="button"
              disabled={forget.isPending}
              onClick={() => {
                forget.mutate(confirmation);
              }}
            >
              {forget.isPending ? 'Forgetting…' : 'Forget for good'}
            </button>
          </div>
        </div>
      ) : (
        <ul>
          {widgets.map((widget) => (
            <li key={widget.widget} className={row}>
              <span>
                {widget.name} ({widget.widget})
              </span>
              <button
                type="button"
                aria-label={`Forget project ${widget.name} (${widget.widget})`}
                onClick={() => {
                  forget.reset();

                  setConfirmation({ clientActionID: crypto.randomUUID(), preview: widget });
                }}
              >
                Forget project
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
