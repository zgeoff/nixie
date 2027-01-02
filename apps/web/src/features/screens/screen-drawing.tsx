import { css } from '@heynixie/design-system/css';
import type { ListedScreen } from './types.ts';

interface ScreenDrawingProps {
  readonly screen: Pick<ListedScreen, 'isOnline' | 'isSignedIn' | 'isOn' | 'showing' | 'layout'>;
}

const monitor = css({
  display: 'grid',
  width: '54px',
  height: '38px',
  padding: '4px',
  borderRadius: '9px',
  backgroundColor: 'text',
  marginBottom: '7px',
  position: 'relative',
  _before: {
    content: '""',
    position: 'absolute',
    bottom: '-6px',
    left: '22px',
    width: '10px',
    height: '6px',
    backgroundColor: 'text',
  },
  _after: {
    content: '""',
    position: 'absolute',
    bottom: '-8px',
    left: '13px',
    width: '28px',
    height: '4px',
    backgroundColor: 'text',
    borderRadius: 'round',
  },
});

const face = css({
  display: 'grid',
  gap: '2px',
  borderRadius: '5px',
  overflow: 'hidden',
  backgroundColor: 'bg.page',
  '&[data-online=true]': { backgroundColor: 'bright.sky' },
  '&[data-layout=true]': { backgroundColor: 'text' },
  '& > span': { backgroundColor: 'bright.sky', borderRadius: '2px' },
});

export function ScreenDrawing(props: ScreenDrawingProps) {
  const screen = props.screen;
  const active = screen.isOn && screen.isSignedIn && screen.isOnline;
  const layout = active && screen.showing?.kind === 'layout' ? screen.layout : null;

  return (
    <span aria-hidden="true" className={monitor}>
      <span
        className={face}
        data-online={active}
        data-layout={layout !== null}
        style={
          layout === null
            ? {}
            : {
                gridTemplateColumns: layout.columns.map((track) => `minmax(0, ${track})`).join(' '),
                gridTemplateRows: layout.rows.map((track) => `minmax(0, ${track})`).join(' '),
              }
        }
      >
        {layout?.regions.map((region) => (
          <span
            key={region.region}
            style={{
              gridColumn: `${String(region.column)} / span ${String(region.columnSpan)}`,
              gridRow: `${String(region.row)} / span ${String(region.rowSpan)}`,
            }}
          />
        ))}
      </span>
    </span>
  );
}
