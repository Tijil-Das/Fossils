create table resource_events (
  id          uuid default gen_random_uuid() primary key,
  user_id     uuid references auth.users     not null,
  resource_id uuid references resources(id)  not null,
  event_type  text check (event_type in ('view','download','like','search_click')),
  created_at  timestamptz default now()
);

create index on resource_events(user_id, created_at desc);
create index on resource_events(resource_id);
