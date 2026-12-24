import type { Scene, ScenePage } from '@heynixie/screen-page';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { pickRegionTextColor } from './pick-region-text-color.ts';

export interface LayoutGridProps {
  readonly layout: NonNullable<Scene['layout']>;
  readonly renderPage: (page: ScenePage, region: string) => ReactNode;
}

const grid = css({
  backgroundColor: 'black',
  color: 'white',
  display: 'grid',
  height: '100%',
  overflow: 'hidden',
  width: '100%',
});

const cell = css({ minHeight: '0', minWidth: '0', overflow: 'hidden', position: 'relative' });

// The regions of a layout in their grid, on black, each on its own background when it has one. A
// change to one region leaves the others as they are, and a blank region draws nothing.
export function LayoutGrid(props: LayoutGridProps): ReactNode {
  const layout = props.layout;

  return (
    <div
      className={grid}
      data-screen="layout"
      style={{
        gridTemplateColumns: layout.columns.map(toTrack).join(' '),
        gridTemplateRows: layout.rows.map(toTrack).join(' '),
      }}
    >
      {layout.regions.map((region) => (
        <div
          className={cell}
          data-region={region.region}
          key={region.region}
          style={{
            ...(region.background === null
              ? {}
              : {
                  backgroundColor: region.background,
                  color: pickRegionTextColor(region.background),
                }),
            gridColumn: `${String(region.column)} / span ${String(region.columnSpan)}`,
            gridRow: `${String(region.row)} / span ${String(region.rowSpan)}`,
          }}
        >
          {region.page === null ? null : props.renderPage(region.page, region.region)}
        </div>
      ))}
    </div>
  );
}

// 2fr as minmax(0, 2fr), so a wide region never pushes the others out of the grid.
function toTrack(track: string): string {
  return `minmax(0, ${track})`;
}
