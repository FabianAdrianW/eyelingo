-- Seria: zdania z fiszek ułożone pod jedną strukturę gramatyczną.
-- Tylko funkcja Edge „seria" (service role) czyta i zapisuje te tabele; klient nie ma do nich dostępu.
create table if not exists public.seria_items (
  lang text not null,
  point text not null,              -- id struktury z banku gramatyki albo 'none'
  ckey text not null,               -- lower(słowo)|lower(tłumaczenie), jak w srs_progress
  v smallint not null default 1,    -- wersja formatu zdań
  data jsonb not null,
  hidden boolean not null default false,
  model text,
  created_at timestamptz not null default now(),
  primary key (lang, point, ckey)
);
alter table public.seria_items enable row level security;
revoke all on public.seria_items from anon, authenticated;

create table if not exists public.seria_reports (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users(id) on delete cascade,
  lang text not null,
  point text not null,
  ckey text not null,
  kind text not null check (kind in ('bad','alt')),
  round smallint,
  answer text,
  created_at timestamptz not null default now()
);
create index if not exists seria_reports_user_day on public.seria_reports (user_id, created_at);
alter table public.seria_reports enable row level security;
revoke all on public.seria_reports from anon, authenticated;

create or replace function public.seria_get(p_lang text, p_point text, p_keys text[], p_v int)
returns table(ckey text, data jsonb) language sql stable security definer set search_path = '' as $$
  select i.ckey, i.data from public.seria_items i
   where i.lang = p_lang and i.point = p_point and i.v = p_v and not i.hidden and i.ckey = any(p_keys);
$$;

-- Zgłoszenie „bad" chowa zdanie od razu (przy następnej serii powstanie nowe). Limit 30 zgłoszeń dziennie na osobę.
create or replace function public.seria_report(p_user uuid, p_lang text, p_point text, p_ckey text, p_kind text, p_answer text, p_round int)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_user is not null and (select count(*) from public.seria_reports r where r.user_id = p_user and r.created_at > now() - interval '1 day') >= 30 then
    return false;
  end if;
  insert into public.seria_reports(user_id, lang, point, ckey, kind, answer, round)
    values (p_user, p_lang, p_point, p_ckey, p_kind, nullif(p_answer, ''), p_round);
  if p_kind = 'bad' then
    update public.seria_items i set hidden = true where i.lang = p_lang and i.point = p_point and i.ckey = p_ckey;
  end if;
  return true;
end $$;

revoke all on function public.seria_get(text, text, text[], int) from public, anon, authenticated;
revoke all on function public.seria_report(uuid, text, text, text, text, text, int) from public, anon, authenticated;
grant execute on function public.seria_get(text, text, text[], int) to service_role;
grant execute on function public.seria_report(uuid, text, text, text, text, text, int) to service_role;

-- Limity dzienne: „seria" = ile razy AI układa nowe zdania (gotowe nie zużywają limitu), „seria_check" = oceny w scence.
create or replace function public._eyl_quota_limit(p_kind text, p_is_pro boolean)
returns integer language sql immutable as $$
  select case p_kind
    when 'alex_chat' then case when p_is_pro then 400 else 15 end
    when 'tts'       then case when p_is_pro then 600 else 80 end
    when 'sentence'  then case when p_is_pro then 300 else 25 end
    when 'discover'  then case when p_is_pro then 200 else 10 end
    when 'lex'       then case when p_is_pro then 500 else 60 end
    when 'seria'       then case when p_is_pro then 40 else 5 end
    when 'seria_check' then case when p_is_pro then 60 else 10 end
    else case when p_is_pro then 200 else 20 end
  end;
$$;

insert into public.ai_models(function_key, primary_model, fallback_model, note)
values ('seria', 'google/gemini-3.5-flash', 'google/gemini-3.5-flash-lite', 'Seria – zdania z fiszek pod strukturę gramatyczną')
on conflict (function_key) do nothing;

insert into public.admin_jobs(key, value) values ('seria_token', encode(extensions.gen_random_bytes(24), 'hex'))
on conflict (key) do nothing;
