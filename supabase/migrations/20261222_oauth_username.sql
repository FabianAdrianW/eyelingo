-- Konto z Google/Facebooka: imię z profilu dostawcy zamiast początku adresu e-mail.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  insert into public.profiles (user_id, username)
  values (new.id, coalesce(
    nullif(btrim(new.raw_user_meta_data->>'username'), ''),
    nullif(btrim(new.raw_user_meta_data->>'given_name'), ''),
    nullif(split_part(btrim(coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', '')), ' ', 1), ''),
    nullif(split_part(coalesce(new.email,''), '@', 1), '')))
  on conflict (user_id) do nothing;
  return new;
end $$;
