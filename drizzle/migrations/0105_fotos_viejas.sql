-- PLA-I109-5: the before-and-after photo pass is gone (PLA-I109-4). Its stills (side «antes» and «despues») are
-- deleted, only a builder's look (side «mira») or an untied still (side null) may be stored, and the box of what changed
-- between two stills (diff) goes with them.
-- The files those rows pointed at are removed by the capture store's own prune (src/captures/store.ts), which runs
-- after every capture and deletes every file no row points at. A file a look shares with an old «despues» row stays.
-- Safe to run twice. Take a backup first: the deleted rows do not come back.
delete from capture_stills where side in ('antes', 'despues');
alter table capture_stills drop constraint if exists capture_stills_side_check;
alter table capture_stills add constraint capture_stills_side_check check (side is null or side = 'mira');
alter table capture_stills drop column if exists diff;
