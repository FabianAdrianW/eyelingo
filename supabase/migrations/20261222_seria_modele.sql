-- UWAGA: jeszcze niewykonana w bazie (22.12.2026), czeka na potwierdzenie właściciela.
-- Seria: tańszy i dokładniejszy model do układania zdań oraz osobny wpis dla korekty.
-- Porównanie z 22.12.2026 (de, jp, uk, ar): gemini-3.7-flash ok. 0,0012 USD za słowo, gemini-3.5-flash ok. 0,012 USD.
-- Bez wpisu „seria_check" funkcja używa modeli zapisanych w net.ts (te same co niżej).
update public.ai_models set primary_model = 'google/gemini-3.7-flash', fallback_model = 'google/gemini-3.5-flash'
 where function_key = 'seria';
insert into public.ai_models(function_key, primary_model, fallback_model, note)
values ('seria_check', 'google/gemini-3.7-flash', 'google/gemini-3.5-flash-lite', 'Seria – korekta zdań i ocena scenki')
on conflict (function_key) do nothing;
