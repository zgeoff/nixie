import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import ConfirmDialogSection from '../../gallery/sections/confirm-dialog.tsx';
import DialogSection from '../../gallery/sections/dialog.tsx';
import FieldGridSection from '../../gallery/sections/field-grid.tsx';
import FormDialogSection from '../../gallery/sections/form-dialog.tsx';
import PressableLinkSection from '../../gallery/sections/pressable-link.tsx';
import PressableSection from '../../gallery/sections/pressable.tsx';
import SegmentedControlSection from '../../gallery/sections/segmented-control.tsx';
import SelectSection from '../../gallery/sections/select.tsx';
import SwitchSection from '../../gallery/sections/switch.tsx';
import TextAreaSection from '../../gallery/sections/text-area.tsx';
import TextFieldSection from '../../gallery/sections/text-field.tsx';
import TextLinkSection from '../../gallery/sections/text-link.tsx';
import TickGroupSection from '../../gallery/sections/tick-group.tsx';
import TickRowSection from '../../gallery/sections/tick-row.tsx';
import { css } from '../styled-system/css';
import { TickBox } from '../tick-box/tick-box.tsx';

const sections = [
  PressableSection,
  PressableLinkSection,
  TextLinkSection,
  TextFieldSection,
  TextAreaSection,
  SelectSection,
  FieldGridSection,
  TickRowSection,
  TickGroupSection,
  SegmentedControlSection,
  SwitchSection,
  DialogSection,
  FormDialogSection,
  ConfirmDialogSection,
];

// The controls of the gallery on one page, for a test that measures them in a browser.
function PartsPage() {
  return (
    <main className={css({ display: 'flex', flexDirection: 'column', gap: '6', padding: '4' })}>
      {sections.map((section) => (
        <section key={section.name}>{createElement(section)}</section>
      ))}
      <label className={css({ alignItems: 'center', display: 'flex', gap: '2' })}>
        <TickBox />
        Words of your own
      </label>
    </main>
  );
}

const root = document.createElement('div');

document.body.append(root);

createRoot(root).render(<PartsPage />);
