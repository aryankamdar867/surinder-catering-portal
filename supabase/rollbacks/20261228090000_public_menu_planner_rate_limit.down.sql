-- Rollback of 20261228090000_public_menu_planner_rate_limit.sql.
-- /api/public-menu-plan refuses requests on Vercel while this function is missing (fails closed).
drop function if exists public.claim_public_menu_plan_slot(text);
drop table if exists public.public_menu_plan_attempts;
notify pgrst, 'reload schema';
