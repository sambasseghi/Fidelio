-- The weekly film sync uses the service role, and rebuilding the film index can take longer than the default limit.
alter role service_role set statement_timeout = '5min';
notify pgrst, 'reload config';
