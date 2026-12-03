import type { ReactNode } from 'react';
import { css } from '../styled-system/css';

export interface ApprovalCodeProps {
  readonly code: {
    readonly runsIn: string;
    readonly network: string;
    readonly credentials: string;
    readonly skillsAccess: string;
    readonly skills: readonly string[];
    readonly files: readonly {
      readonly path: string;
      readonly source: 'file' | 'note' | 'image' | 'page';
    }[];
  };
}

const block = css({
  borderColor: 'border',
  borderWidth: '1px',
  display: 'grid',
  gap: '1',
  maxWidth: '640px',
  padding: '3',
});

const gap = css({ color: 'textMuted', fontSize: 'sm' });

// Where a code run runs and what it gets, in the words the server sends: the sandbox, the network,
// the credentials, how it reads the skills and the input files it is given. It shows no file content.
export function ApprovalCode(props: ApprovalCodeProps): ReactNode {
  const code = props.code;

  return (
    <div aria-label="Code run" className={block} role="group">
      <p className={gap}>Runs in: {code.runsIn}</p>
      <p className={gap}>Network: {code.network}</p>
      <p className={gap}>Credentials: {code.credentials}</p>
      <p className={gap}>
        Skills ({code.skillsAccess}): {code.skills.length === 0 ? 'None' : code.skills.join(', ')}
      </p>
      <p className={gap}>Input files:{code.files.length === 0 ? ' None' : ''}</p>
      {code.files.length === 0 ? null : (
        <ul aria-label="Input files">
          {code.files.map((file) => (
            <li className={gap} key={file.path}>
              {file.path} ({file.source})
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
