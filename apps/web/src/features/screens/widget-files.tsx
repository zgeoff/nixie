import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';

export interface WidgetFilesProps {
  readonly widgetID: string;
  readonly revision: number;
}

// The files of one revision, each opening to its text.
export function WidgetFiles(props: WidgetFilesProps): ReactNode {
  const nixie = useNixieClient();

  const read = useQuery(
    buildOperationQuery(nixie, 'screens.read-widget', {
      widgetID: props.widgetID,
      revision: props.revision,
    }),
  );

  if (read.isPending) {
    return <p className={pageStyles.muted}>Loading the files…</p>;
  }

  if (read.isError) {
    return (
      <p role="alert">
        The files did not load. {describeRequestError(read.error)}{' '}
        <button
          className={pageStyles.button}
          type="button"
          onClick={() => {
            void read.refetch();
          }}
        >
          Retry files
        </button>
      </p>
    );
  }

  const files = read.data.kind === 'files' ? read.data.files : [];

  if (files.length === 0) {
    return <p className={pageStyles.muted}>No files in this revision.</p>;
  }

  return (
    <ul aria-label="Files" className={pageStyles.list}>
      {files.map((file) => (
        <li
          key={file.path}
          className={css({
            borderTopWidth: '1px',
            borderColor: 'border.hairline',
            paddingBlock: '2',
          })}
        >
          {isText(file.mediaType) ? (
            <WidgetFile path={file.path} revision={props.revision} widgetID={props.widgetID} />
          ) : (
            <span>
              {file.path}{' '}
              <span className={pageStyles.muted}>
                {file.mediaType}, {file.bytes} bytes
              </span>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

function isText(mediaType: string): boolean {
  return /^text\/|[/+](?:json|javascript|xml)\b/u.test(mediaType);
}

interface WidgetFileProps extends WidgetFilesProps {
  readonly path: string;
}

function WidgetFile(props: WidgetFileProps): ReactNode {
  const [isOpen, setOpen] = useState(false);

  return (
    <>
      <button
        aria-expanded={isOpen}
        className={css({
          display: 'flex',
          alignItems: 'center',
          gap: '3',
          width: 'full',
          minHeight: '44px',
          textAlign: 'start',
          textStyle: 'menuPlace',
          _hover: { textDecoration: 'underline' },
          _before: {
            content: '""',
            width: '8px',
            height: '8px',
            flexShrink: '0',
            borderRightWidth: '2px',
            borderBottomWidth: '2px',
            borderColor: 'currentColor',
            transform: 'rotate(-45deg)',
          },
          '&[aria-expanded=true]::before': { transform: 'rotate(45deg)' },
        })}
        onClick={() => {
          setOpen(!isOpen);
        }}
        type="button"
      >
        {props.path}
      </button>
      {isOpen ? (
        <WidgetText path={props.path} revision={props.revision} widgetID={props.widgetID} />
      ) : null}
    </>
  );
}

const code = css({
  backgroundColor: 'bg.slip',
  borderRadius: 'block',
  fontFamily: 'mono',
  fontSize: 'sm',
  maxHeight: '20rem',
  overflow: 'auto',
  overflowWrap: 'anywhere',
  padding: '3',
  whiteSpace: 'pre-wrap',
});

function WidgetText(props: WidgetFileProps): ReactNode {
  const nixie = useNixieClient();

  const read = useQuery(
    buildOperationQuery(nixie, 'screens.read-widget', {
      widgetID: props.widgetID,
      revision: props.revision,
      path: props.path,
    }),
  );

  if (read.isPending) {
    return <p className={pageStyles.muted}>Loading the text…</p>;
  }

  if (read.isError) {
    return (
      <p role="alert">
        The text did not load. {describeRequestError(read.error)}{' '}
        <button
          className={pageStyles.button}
          type="button"
          onClick={() => {
            void read.refetch();
          }}
        >
          Retry text
        </button>
      </p>
    );
  }

  const file = read.data.kind === 'file' ? read.data : null;

  return (
    <pre aria-label={`Text of ${props.path}`} className={code}>
      {file?.text ?? file?.copiedText ?? 'This file has no readable text.'}
    </pre>
  );
}
