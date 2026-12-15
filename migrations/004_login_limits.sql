create table if not exists login_limits (
  client_key text primary key,
  fails integer not null default 0,
  lock_until timestamptz
);
