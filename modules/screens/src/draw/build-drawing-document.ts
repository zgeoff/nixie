import { DRAWING_ELEMENT_ID, formatScriptJSON } from '@heynixie/screen-page';
import type { Drawing } from '@heynixie/screen-page';

// The document that the drawing program opens: what to draw, and the script that draws it.
export function buildDrawingDocument(drawing: Drawing): string {
  return [
    '<!doctype html><html><head><meta charset="utf-8">',
    '<style>html, body, #root { margin: 0; width: 100%; height: 100%; overflow: hidden; }</style>',
    '<link rel="stylesheet" href="/drawing.css"></head><body><div id="root"></div>',
    `<script type="application/json" id="${DRAWING_ELEMENT_ID}">${formatScriptJSON(drawing)}</script>`,
    '<script src="/drawing.js"></script></body></html>',
  ].join('');
}
