-- Extra names for films whose titles swap letters for numbers, so the spelled out name counts too.
-- Admin names have priority 0 and are kept by the weekly sync.
insert into film_names (film_id, name, prio, source) values
  (807, 'Seven', 0, 'admin'),          -- Se7en
  (1071585, 'Megan 2.0', 0, 'admin'),  -- M3GAN 2.0
  (1071585, 'Megan 2', 0, 'admin'),
  (1883, 'Malcom X', 0, 'admin')       -- common misspelling of Malcolm X
on conflict do nothing;
select public.refresh_film_index();
