-- Rollback of 20261212090600: nothing to undo safely (it only allows the 'skipped' status the
-- application already uses). Remove the history entry only if you must:
delete from supabase_migrations.schema_migrations where version = '20261212090600';
