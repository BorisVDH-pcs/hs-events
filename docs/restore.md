# Restoring a backup

A copy of the database is made every night by `.github/workflows/db-backup.yml`
and kept in a private repository. The console shows how old the last one is
(**Clan > Health**).

A copy holds accounts, events, scores, evidence rows and settings. It does
**not** hold the screenshots themselves: those are files in Supabase Storage,
and are lost with the project.

## Practising

Actions > **Practise restoring the backup** > Run workflow. It puts the newest
copy into a throwaway Supabase on GitHub's own machine and checks it. The live
site is not involved. Worth doing after a change to the backup, and now and
then.

## For real

Into a **new, empty** Supabase project, never over the old one:

1. Make the project and switch on the `pg_cron` and `pg_net` extensions.
2. Check this repository out as it was on the day of the copy, link the new
   project and run `supabase db push`. This matters: the copy's own
   `schema.sql` leaves out the storage rules, the trigger that gives a new
   account its profile, and the clock that starts and ends events.
3. Stop the clock until you are ready, so that nothing starts, ends or posts in
   Discord: `select cron.alter_job(jobid, active := false) from cron.job;`
4. Get `data.sql` from the backup repository and run
   `scripts/restore-backup.sh <database URL> <folder>`. It refuses a project
   that already has accounts in it, and puts in everything or nothing.
   If it stops at a table that was made by hand, put
   `LEAVE_OUT="name_of_the_table"` in front of the command. The practice
   workflow names the ones known today.
5. Check out the newest version again and `supabase db push` once more.
6. Point the site at the new project: `web/.env.production`, and the
   `SUPABASE_*` secrets of this repository. Deploy the functions
   (**Deploy Edge Functions** > Run workflow).
7. Start the clock: `select cron.alter_job(jobid, active := true) from cron.job;`

Players sign in with their old passwords. Everybody has to sign in again, and
switch notifications on again.
