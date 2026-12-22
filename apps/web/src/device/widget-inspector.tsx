import type { ContractInputs, ContractOutputs } from '@heynixie/contract';
import { useQuery } from '@tanstack/react-query';
import { ignoreRejection } from '@zgeoff/std';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { css } from '../styled-system/css';
import { useNixieClient } from '../utils/use-nixie-client';

const stack = css({ display: 'grid', gap: '2', minWidth: '0', overflowWrap: 'anywhere' });

const toggle = css({
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  gap: '2',
  textAlign: 'left',
  width: 'full',
});

export function WidgetInspector(): ReactNode {
  const devices = useNixieClient().queryUtils.devices;
  const list = useQuery(devices.listWidgets.queryOptions({ gcTime: 0 }));
  const [selected, setSelected] = useState<string | null>(null);

  if (list.isError) {
    return <p role="alert">Widgets did not load. Reload to try again.</p>;
  }

  if (list.isPending || list.data.widgets.length === 0) {
    return null;
  }

  return (
    <section className={stack} aria-label="Widgets">
      <h2 className={css({ fontSize: 'lg', fontWeight: 'bold' })}>Widgets</h2>
      {list.data.widgets.map((item) => {
        const open = item.widget === selected;

        return (
          <div key={item.widget} className={stack}>
            <button
              className={toggle}
              type="button"
              aria-expanded={open}
              onClick={() => {
                const next = open ? null : item.widget;

                setSelected(next);
              }}
            >
              {item.name}
              <span aria-hidden="true">{open ? '−' : '+'}</span>
            </button>
            {open && (
              <WidgetDetails
                widget={item.widget}
                refresh={() => {
                  setSelected(null);
                  ignoreRejection(list.refetch(), 'the query keeps its own error');
                }}
              />
            )}
          </div>
        );
      })}
    </section>
  );
}

const text = css({ fontSize: 'sm', color: 'textMuted' });

const code = css({
  fontFamily: 'mono',
  fontSize: 'sm',
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
  maxHeight: '20rem',
  overflow: 'auto',
  padding: '2',
  borderColor: 'borderStrong',
  borderWidth: '1px',
});

interface WidgetDetailsProps {
  readonly widget: string;
  readonly refresh: () => void;
}

function WidgetDetails(props: WidgetDetailsProps): ReactNode {
  const devices = useNixieClient().queryUtils.devices;
  const [revision, setRevision] = useState<string | null>(null);
  const input = revision === null ? { widget: props.widget } : { widget: props.widget, revision };
  const detail = useQuery(devices.readWidget.queryOptions({ input, gcTime: 0, retry: false }));

  if (detail.isError) {
    return (
      <p role="alert">
        Widget unavailable.{' '}
        <button type="button" onClick={props.refresh}>
          Refresh widgets
        </button>
      </p>
    );
  }

  if (detail.isPending) {
    return <p>Loading widget…</p>;
  }

  const item = detail.data;
  const published = item.published === item.revision;

  return (
    <div className={stack}>
      {item.description !== null && <p>{item.description}</p>}
      <p className={text}>
        {published ? 'Published' : 'Draft'} · {item.revision}
      </p>
      {item.published !== null && item.draft !== item.published && (
        <button
          type="button"
          onClick={() => {
            const next = published ? item.draft : null;

            setRevision(next);
          }}
        >
          {published ? 'View draft' : 'View published'}
        </button>
      )}
      {item.instances.length === 0 ? (
        <p className={text}>No active instances.</p>
      ) : (
        <section className={stack}>
          <h3>Current instances</h3>
          {item.instances.map((instance) => (
            <div key={instance.instance} className={stack}>
              <strong>{instance.name}</strong>
              {instance.placements.length === 0 ? (
                <p className={text}>Not placed</p>
              ) : (
                <ul>
                  {instance.placements.map((place) => (
                    <li className={text} key={JSON.stringify(place)}>
                      {place.device} · {place.region}
                      {place.layout === null ? '' : ` · Saved layout ${place.layout}`}
                    </li>
                  ))}
                </ul>
              )}
              <pre className={code} aria-label={`Inputs for ${instance.name}`}>
                {JSON.stringify(instance.inputs, null, 2)}
              </pre>
            </div>
          ))}
        </section>
      )}
      <WidgetFiles key={item.revision} widget={item} />
    </div>
  );
}

interface WidgetFilesProps {
  readonly widget: ContractOutputs['devices']['readWidget'];
}

function WidgetFiles(props: WidgetFilesProps): ReactNode {
  const widget = props.widget;
  const [path, setPath] = useState<string | null>(null);

  return (
    <section className={stack}>
      <h3>Source files</h3>
      {widget.files.map((file) =>
        file.text ? (
          <div key={file.path} className={stack}>
            <button
              className={toggle}
              type="button"
              aria-expanded={path === file.path}
              onClick={() => {
                const next = path === file.path ? null : file.path;

                setPath(next);
              }}
            >
              {file.path}
              <span aria-hidden="true">{path === file.path ? '−' : '+'}</span>
            </button>
            {path === file.path && (
              <WidgetSource widget={widget.widget} revision={widget.revision} path={file.path} />
            )}
          </div>
        ) : (
          <p key={file.path} className={text}>
            {file.path} · {file.mediaType} · {file.size} bytes
          </p>
        ),
      )}
    </section>
  );
}

function WidgetSource(input: ContractInputs['devices']['readWidgetSource']): ReactNode {
  const devices = useNixieClient().queryUtils.devices;

  const source = useQuery(
    devices.readWidgetSource.queryOptions({ input, gcTime: 0, retry: false }),
  );

  if (source.isError) {
    return <p role="alert">Source unavailable. Reopen the widget to refresh it.</p>;
  }

  if (source.isPending) {
    return <p>Loading source…</p>;
  }

  return (
    <pre className={code} aria-label={input.path}>
      {source.data.body}
    </pre>
  );
}
