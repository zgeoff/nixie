/* oxlint-disable import/no-unassigned-import -- a typeface is a style sheet, which exports nothing */
import '@fontsource/dm-sans/400.css';
import '@fontsource/dm-sans/500.css';
import '@fontsource/dm-sans/700.css';
import '@fontsource/gabarito/500.css';
import '@fontsource/gabarito/600.css';
import '@fontsource/gabarito/700.css';
/* oxlint-enable import/no-unassigned-import */
import type { ComponentType } from 'react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import invariant from 'tiny-invariant';
import { Gallery } from './gallery.tsx';

const files = import.meta.glob<{ readonly default: ComponentType }>('./sections/*.tsx', {
  eager: true,
});

const sections = Object.entries(files).map(([path, module]) => ({
  name: path.replace('./sections/', '').replace('.tsx', ''),
  Section: module.default,
}));

const root = document.querySelector('#root');

invariant(root, 'index.html holds the root element');

// ?part=row shows one part alone.
const part = new URLSearchParams(location.search).get('part');

createRoot(root).render(
  <StrictMode>
    <Gallery sections={sections.filter((section) => part === null || section.name === part)} />
  </StrictMode>,
);
