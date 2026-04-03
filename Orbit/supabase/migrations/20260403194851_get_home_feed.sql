create or replace function get_home_feed(
  p_user_id uuid,
  p_limit int default 20,
  p_offset int default 0
)
returns setof resources
language sql stable
as $$
  with user_tags as (
    select 
      unnest(r.tags) as tag,
      sum(case e.event_type
          when 'download' then 5
          when 'like' then 4
          when 'search_click' then 3
          when 'view' then 1
          else 0 end) as tag_score
    from resource_events e
    join resources r on e.resource_id = r.id
    where e.user_id = p_user_id
    group by 1
  )
  select r.*
  from resources r
  order by 
    (exists (
      select 1 from resource_events e2 
      where e2.user_id = p_user_id 
        and e2.resource_id = r.id 
        and e2.event_type = 'download'
    ))::int asc,
    coalesce((
      select sum(ut.tag_score)
      from unnest(r.tags) t
      join user_tags ut on ut.tag = t
    ), 0) desc,
    r.created_at desc
  limit p_limit offset p_offset;
$$;
