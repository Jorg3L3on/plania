-- PLA-I125-4: «Cómo revisas». How the person who owns this Plania goes over a finished initiative: what its card opens
-- with. It lives on owner_profile (one row, id 1), beside their screen, because it is about the person and not about one
-- project (src/screen/review-mode.ts).
--   wrong   only what is not right, one line per thing (also what null means)
--   all     every photo, one per asked thing
--   live    the app itself, running
-- Additive only. Safe to run twice. Written here, applied by the owner; never applied by an agent to a real database.

alter table owner_profile add column if not exists review text
  constraint owner_profile_review_check check (review is null or review in ('wrong', 'all', 'live'));
