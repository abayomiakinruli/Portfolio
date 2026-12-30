-- Deletes old data every night, as the privacy page promises.
-- Uses pg_cron, which Supabase includes. If it can't be switched on, this shows a
-- warning instead of failing: then turn on pg_cron under Database > Extensions and
-- run the cron.schedule line below in the SQL editor.
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('lazybox-daily-cleanup', '17 3 * * *', 'select public.purge_old_data()');
exception when others then
  raise warning 'Daily cleanup is NOT scheduled: %', sqlerrm;
end;
$$;
