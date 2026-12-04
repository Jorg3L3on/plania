-- PLA-264: a plan reading keeps which window an allowed_warning is about (the stream event's rateLimitType) and
-- whether every unified window said «allowed», so a weekly early warning below the owner's guard percentage stops
-- nothing, and a hold shows the reset of the window that stops runs. Both nullable: older rows and /usage probe
-- readings say neither, and keep stopping on allowed_warning as before. Additive only.
-- Safe to run twice. Written here, applied by the owner; never applied by an agent to a real database.

alter table plan_readings add column if not exists warning_window text;
alter table plan_readings add column if not exists windows_allowed boolean;
