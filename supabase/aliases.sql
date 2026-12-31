-- Extra names for films whose titles swap letters for numbers, so the spelled out name counts too.
-- Admin names have priority 0 and are kept by the weekly sync.
insert into film_names (film_id, name, prio, source) values
  (807, 'Seven', 0, 'admin'),          -- Se7en
  (1071585, 'Megan 2.0', 0, 'admin'),  -- M3GAN 2.0
  (1071585, 'Megan 2', 0, 'admin'),
  (1883, 'Malcom X', 0, 'admin'),      -- common misspelling of Malcolm X
  (31414, 'Santantango', 0, 'admin'),  -- common misspellings of Satantango
  (31414, 'Santatango', 0, 'admin'),
  (153518, 'Angry Birds', 0, 'admin'),   -- The Angry Birds Movie, 2 and 3
  (153518, 'Angry Birds 1', 0, 'admin'),
  (454640, 'Angry Birds 2', 0, 'admin'),
  (1300926, 'Angry Birds 3', 0, 'admin')
on conflict do nothing;
update film_names set prio = 0, source = 'admin' where film_id = 153518 and name = 'Angry Birds'; -- it was a TMDB name, now kept for good
-- Birds of Prey should mean the Harley Quinn film, not the little known 1968 one
update film_names set prio = 0, source = 'admin' where film_id = 495764 and key = 'birdsofprey';
-- Films with a person or brand in front of a title another film also has. The short title now counts as
-- their own title, so the better known film comes first and the other comes on the second go.
update film_names set prio = 1, source = 'admin' where (film_id, name) in (
  (531219, 'The Witches'), (6114, 'Dracula'), (555604, 'Pinocchio'), (882569, 'The Covenant'),
  (1304313, 'The Mummy'), (4543, 'The Meaning of Life'), (11153, 'Vacation'));
-- "Movie" films that count without the word. Priority 1 puts the best known film with that name first.
insert into film_names (film_id, name, prio, source) values
  (35, 'The Simpsons', 1, 'admin'), (324849, 'Lego Batman', 1, 'admin'), (274862, 'Lego Ninjago', 1, 'admin'),
  (748783, 'Garfield', 1, 'admin') -- comes after the 2004 Garfield
on conflict do nothing;
select public.refresh_film_index();
