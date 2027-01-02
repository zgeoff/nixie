import { css } from '../../src/css.ts';
import { PressableLink } from '../../src/index.ts';

const kinds = ['sky', 'pink', 'plain', 'quiet'] as const;
const row = css({ alignItems: 'center', display: 'flex', flexWrap: 'wrap', gap: '3' });

export default function PressableLinkSection() {
  return (
    <div className={row}>
      {kinds.map((kind) => (
        <PressableLink arrow href="#beds" key={kind} kind={kind} label="Garden beds" size="small" />
      ))}
      <PressableLink href="#new" icon="add" kind="sky" label="New bed" size="medium" />
      <PressableLink
        href="#new"
        icon="add"
        kind="sky"
        label="New bed"
        shape="round"
        size="medium"
      />
      <PressableLink
        arrow
        href="#long"
        kind="plain"
        label="Every packet of seeds that is still in the shed from last year"
        size="medium"
      />
    </div>
  );
}
