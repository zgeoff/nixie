// v1's empty tables of screens and widgets, which every v1 source holds.
export const V1_SCREENS_TABLES = [
  'create table projects (project_id text primary key, scope text not null, key_id text unique not null, head text not null, state text not null)',
  'create table project_revisions (revision text primary key, project_id text not null, operation text unique not null, sequence integer not null, manifest blob not null)',
  'create table project_pins (project_id text not null, reference text not null, revision text not null, primary key (project_id, reference))',
  'create table project_versions (blob_id text primary key, project_id text not null, digest text not null, size integer not null)',
  'create table project_pending (stage_id text primary key, key_id text, blob_ids text not null)',
  'create table project_blobs (blob_id text primary key, sealed blob not null)',
  'create table project_copies (project_id text not null, sequence integer not null, primary key (project_id, sequence))',
  'create table device_widgets (widget_id text primary key, draft text not null, published text, name blob not null, bundle blob, call_sequence integer, retired integer not null)',
  'create table widget_instances (instance_id text primary key, widget_id text not null, state blob not null, retired integer not null)',
  'create table devices (device_id text primary key, identity_id text not null, name text not null, capabilities text not null, shown_sequence integer, idle_sequence integer, updated_at integer not null, device_kind text not null)',
  'create table device_layouts (device_id text primary key, layout_sequence integer not null, updated_at integer not null)',
  'create table device_regions (device_id text not null, region text not null, shown_sequence integer not null, primary key (device_id, region))',
  'create table device_saved_layouts (saved_id text primary key, device_id text not null, name text not null, layout_sequence integer not null, regions text not null, saved_at integer not null)',
  'create table device_packages (package_id text primary key, name text not null, version text not null, integrity text not null, unpacked_bytes integer not null, publisher text not null, files text not null, added_sequence integer not null)',
  'create table device_content_copies (source_sequence integer not null, result_sequence integer not null, primary key (source_sequence, result_sequence))',
] as const;
