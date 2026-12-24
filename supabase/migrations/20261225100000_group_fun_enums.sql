-- Group fun and hosting, part 1: the enum values.
--
-- In their own file because Postgres cannot use an enum value in the
-- transaction that adds it, the same reason as 20261116120000_regions_enums.

-- A host wrote to everyone in the event. Public.
alter type event_type add value if not exists 'host_announcement';

-- The event starts, or ends, soon. Public. Written by the scheduler.
alter type event_type add value if not exists 'reminder';
