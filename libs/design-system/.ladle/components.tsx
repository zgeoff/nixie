import './styles.css';
import '@fontsource/gabarito/500.css';
import '@fontsource/gabarito/600.css';
import '@fontsource/gabarito/700.css';
import '@fontsource/dm-sans/400.css';
import '@fontsource/dm-sans/500.css';
import { css } from '@heynixie/styled-system';
import type { ReactNode } from 'react';

// Ladle finds its provider by the syntax of this export, and fails on an exported function
export const Provider = ThemedPage;

// The part of Ladle's GlobalProvider props that this reads. Ladle's own type pulls its source into
// the type check, which fails there.
interface ProviderProps {
  readonly children: ReactNode;
  readonly globalState: { readonly theme: string };
}

const pageStyles = css({
  backgroundColor: 'bg.page',
  color: 'text',
  minHeight: '[100vh]',
  padding: '[32px]',
});

function ThemedPage(props: ProviderProps) {
  return (
    <div className={pageStyles} data-theme={props.globalState.theme}>
      {props.children}
    </div>
  );
}
