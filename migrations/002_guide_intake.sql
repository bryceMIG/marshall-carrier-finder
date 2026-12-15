alter table guides add column if not exists added_by text not null default '';
alter table guides add column if not exists added_at timestamptz;
alter table guides add column if not exists approved_by text not null default '';
alter table guides add column if not exists approved_at timestamptz;
alter table guides add column if not exists file_name text not null default '';
alter table guides add column if not exists file_bytes bytea;
