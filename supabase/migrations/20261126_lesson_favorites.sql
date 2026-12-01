-- Lesson favorites: a student marks a lesson as a favorite to find it again.
-- Server truth only — the browser only mirrors it. Rows belong to the owner.

create table if not exists lesson_favorites (
  user_id uuid not null references profiles(id) on delete cascade,
  video_id uuid not null references videos(id) on delete cascade,
  created_at timestam not null default now(),
  primary key (user_id, video_id)
);

alter table lesson_favorites enable row level security;

drop policy if exists "lesson_favorites own rows" on lesson_favorites;
create policy "lesson_favorites own rows" on lesson_favorites
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Favorited lesson indexes for one course. Empty array when there are none.
create or replace function public.favorite_lesson_indexes(p_course_slug text)
returns int[]
language sql stable security definer set search_path = public as $$
  select coalesce(
    (
      select array_agg(v.sort_order order by v.sort_order)
        from lesson_favorites f
        join videos v on v.id = f.video_id
        join courses c on c.id = v.course_id
       where f.user_id = auth.uid()
         and c.slug = p_course_slug
    ),
    '{}'::int[]
  );
$$;

-- Toggle one lesson. Only an enrolled student (or an admin testing the
-- course) may favorite a lesson of that course.
create or replace function public.set_lesson_favorite(p_video uuid, p_favorite boolean)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'not signed in';
  end if;

  if not exists (
    select 1
      from videos v
      join courses c on c.id = v.course_id
      join enrollments e on e.course_id = c.id
     where v.id = p_video
       and e.user_id = v_user
       and e.status = 'approved'
  ) and not is_admin() then
    raise exception 'not enrolled';
  end if;

  if p_favorite then
    insert into lesson_favorites (user_id, video_id)
    values (v_user, p_video)
    on conflict (user_id, video_id) do nothing;
  else
    delete from lesson_favorites
     where user_id = v_user
       and video_id = p_video;
  end if;

  return p_favorite;
end $$;

grant execute on function public.favorite_lesson_indexes(text) to authenticated;
grant execute on function public.set_lesson_favorite(uuid, boolean) to authenticated;
