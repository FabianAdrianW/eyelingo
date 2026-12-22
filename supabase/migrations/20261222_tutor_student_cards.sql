-- Eyelingo — Tryb nauczyciela v3: karta ucznia (także bez konta) i postęp z lekcji
-- 1. Uczeń istnieje u nauczyciela od razu, bez konta (tutor_links.student_id = null).
--    Konto podpina się później kodem wystawionym na tę kartę — katalog i postęp z lekcji już czekają.
-- 2. Nauka z uczniem na urządzeniu nauczyciela zapisuje się na karcie ucznia (tutor_lesson_progress),
--    nigdy w srs_progress nauczyciela. Przy podpięciu konta słowa przechodzą do powtórek ucznia
--    (bez nadpisywania tego, co uczeń już ma).
-- 3. Odejście ucznia (rozłączenie, usunięcie konta) nie kasuje katalogu nauczyciela.
-- 4. Nauczyciel może przez API zmieniać wyłącznie przydomek ucznia — nie może sam podpiąć cudzego konta.
begin;

alter table public.tutor_links alter column student_id drop not null;
alter table public.tutor_links drop constraint if exists tutor_links_student_id_fkey;
alter table public.tutor_links add constraint tutor_links_student_id_fkey
  foreign key (student_id) references auth.users(id) on delete set null;

alter table public.tutor_link_codes add column if not exists link_id uuid references public.tutor_links(id) on delete cascade;
create index if not exists tutor_link_codes_link_idx on public.tutor_link_codes(link_id);

create table if not exists public.tutor_lesson_progress (
  link_id       uuid not null references public.tutor_links(id) on delete cascade,
  card_key      text not null check (char_length(card_key) <= 600),
  word          text not null default '' check (char_length(word) <= 300),
  translation   text not null default '' check (char_length(translation) <= 300),
  lang          text not null default '' check (char_length(lang) <= 8),
  flashcard_id  bigint,
  ease_factor   numeric not null default 2.5,
  repetitions   integer not null default 0,
  interval_days integer not null default 1,
  next_review   date    not null default current_date,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  primary key (link_id, card_key)
);
alter table public.tutor_lesson_progress enable row level security;
revoke all on public.tutor_lesson_progress from anon;
grant select, insert, update, delete on public.tutor_lesson_progress to authenticated;
drop policy if exists tutor_lesson_progress_tutor on public.tutor_lesson_progress;
create policy tutor_lesson_progress_tutor on public.tutor_lesson_progress
  for all to authenticated
  using (public.tutor_owns_link(link_id) and public.tutor_is_pro(auth.uid()))
  with check (public.tutor_owns_link(link_id) and public.tutor_is_pro(auth.uid()));

-- Domyślne uprawnienie UPDATE pozwalało nauczycielowi wpisać dowolny student_id z pominięciem zgody ucznia.
revoke insert, update, delete, truncate on public.tutor_links from authenticated, anon;
grant update (label) on public.tutor_links to authenticated;

-- ───────────── Nauczyciel ─────────────
create or replace function public.tutor_create_student(p_label text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_label text := nullif(btrim(coalesce(p_label,'')), ''); v_id uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not public.tutor_is_pro(auth.uid()) then raise exception 'pro_required'; end if;
  if v_label is null or char_length(v_label) > 80 then raise exception 'bad_label'; end if;
  if (select count(*) from public.tutor_links where tutor_id = auth.uid()) >= 300 then raise exception 'too_many_students'; end if;
  insert into public.tutor_links(tutor_id, student_id, label) values (auth.uid(), null, v_label) returning id into v_id;
  return v_id;
end $$;

-- Kod na konkretną kartę (p_link) albo ogólny (bez argumentu — zgodność ze starszą wersją aplikacji). Ważny 7 dni.
drop function if exists public.tutor_create_link_code();
create or replace function public.tutor_create_link_code(p_link uuid default null) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code text; v_bytes bytea; i int; v_try int := 0;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not public.tutor_is_pro(auth.uid()) then raise exception 'pro_required'; end if;
  if p_link is not null then
    perform 1 from public.tutor_links where id = p_link and tutor_id = auth.uid() and student_id is null;
    if not found then raise exception 'not_found'; end if;
    delete from public.tutor_link_codes where link_id = p_link and used_at is null;  -- nowy kod unieważnia poprzedni
  end if;
  -- zużyte i dawno wygasłe kody sprzątamy po 30 dniach, żeby uczeń dostał właściwy komunikat (wygasł / wykorzystany)
  delete from public.tutor_link_codes where tutor_id = auth.uid() and expires_at < now() - interval '30 days';
  if (select count(*) from public.tutor_link_codes where tutor_id = auth.uid() and used_at is null and expires_at > now()) >= 100 then
    raise exception 'too_many_codes';
  end if;
  loop
    v_bytes := gen_random_bytes(8); v_code := '';
    for i in 0..7 loop
      v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % 32) + 1, 1);
    end loop;
    begin
      insert into public.tutor_link_codes(code, tutor_id, expires_at, link_id)
      values (v_code, auth.uid(), now() + interval '7 days', p_link);
      return v_code;
    exception when unique_violation then
      v_try := v_try + 1; if v_try > 5 then raise; end if;
    end;
  end loop;
end $$;

drop function if exists public.tutor_list_students();
create function public.tutor_list_students()
returns table(link_id uuid, student_id uuid, label text, student_name text, created_at timestamptz,
              connected boolean, code text, code_expires_at timestamptz, lesson_words integer, lesson_due integer, last_lesson timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not public.tutor_is_pro(auth.uid()) then raise exception 'pro_required'; end if;
  return query
    select l.id, l.student_id, l.label,
           (case when l.student_id is null then coalesce(l.label,'Uczeń') else coalesce(nullif(p.username,''),'Uczeń') end)::text,
           l.created_at, l.student_id is not null, c.code, c.expires_at,
           coalesce(g.n,0)::int, coalesce(g.due,0)::int, g.last
      from public.tutor_links l
      left join public.profiles p on p.user_id = l.student_id
      left join lateral (select k.code, k.expires_at from public.tutor_link_codes k
                          where k.link_id = l.id and k.used_at is null and k.expires_at > now()
                          order by k.expires_at desc limit 1) c on true
      left join lateral (select count(*) n, count(*) filter (where t.next_review <= current_date) due, max(t.updated_at) last
                           from public.tutor_lesson_progress t where t.link_id = l.id) g on true
     where l.tutor_id = auth.uid() order by l.created_at desc;
end $$;

-- Scalenie dwóch pozycji tej samej osoby: karta bez konta → uczeń połączony.
create or replace function public.tutor_merge_students(p_from uuid, p_to uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_label text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not public.tutor_is_pro(auth.uid()) then raise exception 'pro_required'; end if;
  if p_from = p_to then raise exception 'not_found'; end if;
  perform 1 from public.tutor_links where id in (p_from, p_to) and tutor_id = auth.uid() order by id for update;
  select label into v_label from public.tutor_links where id = p_from and tutor_id = auth.uid() and student_id is null;
  if not found then raise exception 'not_found'; end if;
  perform 1 from public.tutor_links where id = p_to and tutor_id = auth.uid();
  if not found then raise exception 'not_found'; end if;
  perform public._tutor_move_card(p_from, p_to);
  update public.tutor_links set label = coalesce(label, v_label) where id = p_to;
  delete from public.tutor_links where id = p_from;
end $$;

create or replace function public._tutor_move_card(p_from uuid, p_to uuid) returns void
language sql security definer set search_path = public as $$
  insert into public.tutor_link_sets(link_id, set_id, created_at)
    select p_to, set_id, created_at from public.tutor_link_sets where link_id = p_from on conflict do nothing;
  insert into public.tutor_lesson_progress as t
    (link_id,card_key,word,translation,lang,flashcard_id,ease_factor,repetitions,interval_days,next_review,created_at,updated_at)
    select p_to,card_key,word,translation,lang,flashcard_id,ease_factor,repetitions,interval_days,next_review,created_at,updated_at
      from public.tutor_lesson_progress where link_id = p_from
    on conflict (link_id,card_key) do update set ease_factor=excluded.ease_factor, repetitions=excluded.repetitions,
      interval_days=excluded.interval_days, next_review=excluded.next_review, updated_at=excluded.updated_at
      where excluded.updated_at > t.updated_at;
$$;

-- Nauczyciel odpina konto, ale zostawia sobie kartę ucznia z katalogiem.
create or replace function public.tutor_detach_student(p_link uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  update public.tutor_links l set student_id = null,
         label = coalesce(l.label, (select nullif(left(p.username,80),'') from public.profiles p where p.user_id = l.student_id), 'Uczeń')
   where l.id = p_link and l.tutor_id = auth.uid() and l.student_id is not null;
  if not found then raise exception 'not_found'; end if;
end $$;

-- Uczeń: rozłącza się, karta zostaje u nauczyciela. Nauczyciel: usuwa ucznia razem z katalogiem.
create or replace function public.tutor_unlink(p_link uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  update public.tutor_links l set student_id = null,
         label = coalesce(l.label, (select nullif(left(p.username,80),'') from public.profiles p where p.user_id = l.student_id), 'Uczeń')
   where l.id = p_link and l.student_id = auth.uid();
  if found then return; end if;
  delete from public.tutor_links where id = p_link and tutor_id = auth.uid();
  if not found then raise exception 'not_found'; end if;
end $$;

-- ───────────── Uczeń ─────────────
create or replace function public._tutor_code_state(p_code text) returns text
language sql stable security definer set search_path = public as $$
  select case when c.code is null then 'invalid_code'
              when c.tutor_id = auth.uid() then 'own_code'
              when c.used_at is not null then 'used_code'
              when c.expires_at <= now() then 'expired_code'
              when c.link_id is not null and exists(select 1 from public.tutor_links l where l.id = c.link_id and l.student_id is not null) then 'used_code'
              else 'ok' end
    from (select 1) one left join public.tutor_link_codes c on c.code = p_code
$$;

create or replace function public.tutor_preview_code(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_code text := upper(regexp_replace(coalesce(p_code,''), '[^A-Za-z0-9]', '', 'g')); v_state text; r record;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  perform public._tutor_check_attempts();
  v_state := public._tutor_code_state(v_code);
  if v_state <> 'ok' then
    if v_state = 'invalid_code' then insert into public.tutor_redeem_attempts(user_id) values (auth.uid()); end if;
    return jsonb_build_object('ok', false, 'error', v_state);
  end if;
  select c.tutor_id, c.link_id, coalesce(nullif(p.username,''), 'Nauczyciel') as tutor_name into r
    from public.tutor_link_codes c left join public.profiles p on p.user_id = c.tutor_id where c.code = v_code;
  if r.link_id is null and exists(select 1 from public.tutor_links where tutor_id = r.tutor_id and student_id = auth.uid()) then
    return jsonb_build_object('ok', false, 'error', 'already_linked');
  end if;
  return jsonb_build_object('ok', true, 'tutor_name', r.tutor_name,
    'sets', (select count(*) from public.tutor_link_sets s where s.link_id = r.link_id),
    'words', (select count(*) from public.tutor_lesson_progress t where t.link_id = r.link_id));
end $$;

create or replace function public.tutor_redeem_code(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_code text := upper(regexp_replace(coalesce(p_code,''), '[^A-Za-z0-9]', '', 'g'));
        v_state text; r record; v_link uuid; v_words int := 0;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  perform public._tutor_check_attempts();
  perform 1 from public.tutor_link_codes where code = v_code for update;
  v_state := public._tutor_code_state(v_code);
  if v_state <> 'ok' then
    if v_state = 'invalid_code' then insert into public.tutor_redeem_attempts(user_id) values (auth.uid()); end if;
    return jsonb_build_object('ok', false, 'error', v_state);
  end if;
  select code, tutor_id, link_id into r from public.tutor_link_codes where code = v_code;
  select id into v_link from public.tutor_links where tutor_id = r.tutor_id and student_id = auth.uid();

  if r.link_id is null then
    if v_link is not null then return jsonb_build_object('ok', false, 'error', 'already_linked'); end if;
    insert into public.tutor_links(tutor_id, student_id) values (r.tutor_id, auth.uid())
      on conflict (tutor_id, student_id) do nothing returning id into v_link;
    if v_link is null then return jsonb_build_object('ok', false, 'error', 'already_linked'); end if;
    update public.tutor_link_codes set used_at = now() where code = r.code;
  else
    -- słowa z lekcji → powtórki ucznia; to, co uczeń już ma, zostaje nietknięte
    insert into public.srs_progress(user_id,card_key,word,translation,lang,source,flashcard_id,ease_factor,repetitions,interval_days,next_review)
      select auth.uid(),card_key,word,translation,lang,case when flashcard_id is null then 'custom' else 'eyelingo' end,
             flashcard_id,ease_factor,repetitions,interval_days,next_review
        from public.tutor_lesson_progress where link_id = r.link_id
      on conflict (user_id,card_key) do nothing;
    get diagnostics v_words = row_count;
    update public.tutor_link_codes set used_at = now() where code = r.code;
    if v_link is not null then
      -- uczeń był już połączony ogólnym kodem: karta wchodzi w istniejące połączenie
      perform public._tutor_move_card(r.link_id, v_link);
      update public.tutor_links set label = coalesce(label, (select label from public.tutor_links where id = r.link_id)) where id = v_link;
      delete from public.tutor_links where id = r.link_id;
    else
      update public.tutor_links set student_id = auth.uid() where id = r.link_id and student_id is null;
      if not found then raise exception 'not_found'; end if;
      v_link := r.link_id;
    end if;
  end if;
  return jsonb_build_object('ok', true, 'link_id', v_link, 'words', v_words,
    'tutor_name', coalesce((select nullif(username,'') from public.profiles where user_id = r.tutor_id), 'Nauczyciel'));
end $$;

revoke all on function public._tutor_move_card(uuid,uuid), public._tutor_code_state(text) from public, anon, authenticated;
revoke all on function public.tutor_create_student(text), public.tutor_create_link_code(uuid), public.tutor_list_students(),
  public.tutor_merge_students(uuid,uuid), public.tutor_detach_student(uuid), public.tutor_unlink(uuid),
  public.tutor_preview_code(text), public.tutor_redeem_code(text) from public, anon;
grant execute on function public.tutor_create_student(text), public.tutor_create_link_code(uuid), public.tutor_list_students(),
  public.tutor_merge_students(uuid,uuid), public.tutor_detach_student(uuid), public.tutor_unlink(uuid),
  public.tutor_preview_code(text), public.tutor_redeem_code(text) to authenticated;

notify pgrst, 'reload schema';
commit;
