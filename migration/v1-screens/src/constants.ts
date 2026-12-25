// Every v1 table that this importer accounts for, with why a row of it stays out.
export const V1_SCREEN_TABLES = {
  projects: 'a widget whose key is gone, so nothing opens its files',
  project_revisions: 'a revision of a widget that was left out',
  project_versions: 'the bytes of a widget that was left out, or of a file that no revision names',
  project_blobs: 'the bytes of a widget that was left out, or of a file that no revision names',
  project_pins: "v1's mark on the draft and the published revision, which each widget says itself",
  project_pending: 'a change that v1 never finished',
  project_copies: "v1's note of which records quote a widget, which each record now says itself",
  device_widgets: 'a widget whose key is gone, so nothing opens its files',
  widget_instances: 'an instance that nothing opens, or whose widget was left out',
  devices: 'a device that kept no layout; each one signs in again',
  device_layouts: 'a layout that was cleared, or that no record describes',
  device_regions: 'a region that showed no widget; the layout keeps the region empty',
  device_saved_layouts: 'a layout that no record describes',
  device_packages: 'a package, whose files v1 kept outside its database, so you add it again',
  device_content_copies:
    "v1's note of which records quote what a screen showed; history keeps both",
} as const;

// The path that held a widget's name and settings among its files.
export const V1_MANIFEST_PATH = 'widget.json';
