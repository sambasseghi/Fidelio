-- Extra names for films whose titles swap letters for numbers, so the spelled out name counts too.
-- Admin names have priority 0 and are kept by the weekly sync.
insert into film_names (film_id, name, prio, source) values
  (807, 'Seven', 0, 'admin'),          -- Se7en
  (1071585, 'Megan 2.0', 0, 'admin'),  -- M3GAN 2.0
  (1071585, 'Megan 2', 0, 'admin'),
  (1883, 'Malcom X', 0, 'admin')       -- common misspelling of Malcolm X
on conflict do nothing;
-- Birds of Prey should mean the Harley Quinn film, not the little known 1968 one
update film_names set prio = 0, source = 'admin' where film_id = 495764 and key = 'birdsofprey';
select public.refresh_film_index();
