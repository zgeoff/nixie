// Every v1 table that this importer accounts for, with why a row of it stays out.
export const V1_SCREEN_TABLES = {
  projects: "a widget that was left out, because its newest revision doesn't come in",
  project_revisions: 'a revision of a widget that was left out',
  project_versions: 'the bytes of a widget that was left out, or of a file that no revision names',
  project_blobs: 'the bytes of a widget that was left out, or of a file that no revision names',
  project_pins: "v1's mark on the draft and the published revision, which each widget says itself",
  project_pending: 'a change that v1 never finished',
  project_copies: "v1's note of which records quote a widget, which each record now says itself",
  device_widgets: "a widget that was left out, because its newest revision doesn't come in",
  widget_instances: 'an instance that nothing opens, or whose widget was left out',
  devices: 'a screen or a browser, whose session ends with the move; sign it in again',
  device_layouts: 'what a screen showed; it signs in anew, and the assistant sets its layout again',
  device_regions: 'what a screen showed; it signs in anew, and the assistant sets its layout again',
  device_saved_layouts: 'a layout of a screen that signs in anew, and it goes back on no other',
  device_packages: "a package whose files are gone, or aren't the ones that v1 recorded",
  device_content_copies:
    "v1's note of which records quote what a screen showed; history keeps both",
} as const;

// The path that held a widget's name and settings among its files.
export const V1_MANIFEST_PATH = 'widget.json';
