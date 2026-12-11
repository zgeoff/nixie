import type { ReactNode } from 'react';
import { splitEvidenceMessage } from '../conversation/split-evidence-message';
import { formatMemoryChecks } from '../memory/format-memory-checks';
import { formatMemoryDate } from '../memory/format-memory-date';
import { formatMemoryProvenance } from '../memory/format-memory-provenance';
import { formatMemorySource } from '../memory/format-memory-source';
import { css } from '../styled-system/css';
import type { MemoryVersion } from '../types';
import { MessageImage } from './message-image';
import { WordDiff } from './word-diff';

export interface MemoryVersionListProps {
  readonly versions: readonly MemoryVersion[];
}

const list = css({ display: 'flex', flexDirection: 'column', gap: '3', marginBlock: '2' });

export function MemoryVersionList(props: MemoryVersionListProps): ReactNode {
  const versions = props.versions;

  return (
    <ol aria-label="History" className={list}>
      {versions.map((version, index) => (
        <VersionEntry key={version.version} previous={versions[index - 1]} version={version} />
      ))}
    </ol>
  );
}

interface VersionEntryProps {
  readonly version: MemoryVersion;
  readonly previous: MemoryVersion | undefined;
}

const entry = css({ borderInlineStartWidth: '2px', paddingInlineStart: '3' });
const meta = css({ color: 'textMuted', fontSize: 'sm' });

function VersionEntry(props: VersionEntryProps): ReactNode {
  const version = props.version;

  return (
    <li aria-label={`Version ${version.version}`} className={entry}>
      <VersionMeta version={version} />
      {version.status === 'readable' ? (
        <VersionText previous={props.previous} version={version} />
      ) : (
        <p className={meta}>{formatUnavailableText(version)}</p>
      )}
      <VersionSources version={version} />
      <VersionEvidence version={version} />
      <VersionPhoto version={version} />
      <VersionProvenance version={version} />
    </li>
  );
}

const changes = {
  created: 'Created',
  edited: 'Edited',
  retired: 'Retired',
  restored: 'Restored',
  undone: 'Undone',
};

interface VersionProps {
  readonly version: MemoryVersion;
}

function VersionMeta(props: VersionProps): ReactNode {
  const version = props.version;
  const date = formatMemoryDate(version.recordedAt);

  if (version.isBridge) {
    return (
      <p className={meta}>
        Version {version.version} · Kept when a message was removed · {date}
      </p>
    );
  }

  return (
    <p className={meta}>
      Version {version.version} · {changes[version.change]} · {date} ·{' '}
      {formatMemoryProvenance(version.origin, version.source)}
    </p>
  );
}

function VersionText(props: VersionEntryProps): ReactNode {
  const text = props.version.text ?? '';
  const before = props.previous?.status === 'readable' ? props.previous.text : undefined;

  return (
    <>
      <p className={css({ whiteSpace: 'pre-wrap' })}>{text}</p>
      {before === undefined || before === text ? null : (
        <p aria-label="Changes" className={css({ fontSize: 'sm', whiteSpace: 'pre-wrap' })}>
          <WordDiff after={text} before={before} />
        </p>
      )}
    </>
  );
}

function formatUnavailableText(version: MemoryVersion): string {
  if (version.isRemoved) {
    return '(removed with a message it quoted)';
  }

  return version.status === 'shredded' ? '(forgotten)' : '(text unavailable)';
}

const sourceList = css({ display: 'flex', flexDirection: 'column', gap: '1', marginBlock: '1' });

// The events a version cites. Each one opens to the event's text, unless a forget removed it.
function VersionSources(props: VersionProps): ReactNode {
  const sources = props.version.sources;

  if (sources.length === 0) {
    return null;
  }

  return (
    <ul aria-label="Cited events" className={sourceList}>
      {sources.map((source) => (
        <li key={source.eventID}>
          {source.text === null ? (
            <span className={meta}>{formatMemorySource(source)}</span>
          ) : (
            <details>
              <summary className={meta}>{formatMemorySource(source)}</summary>
              <blockquote className={css({ whiteSpace: 'pre-wrap' })}>
                {source.text}
                {source.isCut ? '…' : ''}
              </blockquote>
            </details>
          )}
        </li>
      ))}
    </ul>
  );
}

const evidenceBox = css({ backgroundColor: 'surface', marginBlock: '1', padding: '2' });

function VersionEvidence(props: VersionProps): ReactNode {
  const evidence = props.version.evidence;
  const quote = props.version.evidenceQuote;

  if (evidence?.message?.status === 'readable') {
    const split = splitEvidenceMessage(evidence.message.text ?? '', evidence.start, evidence.end);

    return (
      <figure aria-label="Evidence" className={evidenceBox}>
        <blockquote className={css({ whiteSpace: 'pre-wrap' })}>
          {split.before}
          <mark>{split.quote}</mark>
          {split.after}
        </blockquote>
        <figcaption className={meta}>From your message</figcaption>
      </figure>
    );
  }

  if (quote === null) {
    return null;
  }

  return (
    <figure aria-label="Evidence" className={evidenceBox}>
      <blockquote className={css({ whiteSpace: 'pre-wrap' })}>
        <mark>{quote}</mark>
      </blockquote>
      <figcaption className={meta}>{formatMissingMessage(evidence?.message?.status)}</figcaption>
    </figure>
  );
}

function formatMissingMessage(status: string | undefined): string {
  if (status === 'shredded') {
    return 'The message it came from was forgotten';
  }

  return status === undefined
    ? 'The quote it came from'
    : 'The message it came from is unavailable';
}

function VersionPhoto(props: VersionProps): ReactNode {
  const image = props.version.image;

  if (image === null) {
    return null;
  }

  return (
    <figure aria-label="Photo" className={evidenceBox}>
      <MessageImage {...image} />
      <figcaption className={meta}>From your photo</figcaption>
    </figure>
  );
}

const factList = css({ color: 'textMuted', fontSize: 'sm' });

function VersionProvenance(props: VersionProps): ReactNode {
  const version = props.version;

  const facts = [
    ['Task', version.taskID],
    ['Proposal', version.proposalID],
    ['Checks', version.checks === null ? null : formatMemoryChecks(version.checks)],
    ['Model', version.writerModel],
  ].filter((fact): fact is [string, string] => typeof fact[1] === 'string' && fact[1] !== '');

  if (facts.length === 0) {
    return null;
  }

  return (
    <dl className={factList}>
      {facts.map(([term, value]) => (
        <div key={term} className={css({ display: 'flex', gap: '1' })}>
          <dt>{term}:</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
