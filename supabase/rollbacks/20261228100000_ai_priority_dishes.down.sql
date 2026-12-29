-- Rollback of 20261228100000_ai_priority_dishes.sql. The AI Menu Planner keeps working
-- without priorities (it treats a missing table as "no priority dishes").
drop table if exists public.ai_priority_dishes;
drop function if exists public.ai_priority_audit();
drop function if exists public.ai_priority_touch();
notify pgrst, 'reload schema';
