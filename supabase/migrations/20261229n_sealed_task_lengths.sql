-- Sealed text is longer than the text it holds (apps/web/src/lib/chat/sealed.ts). The limits of
-- 120 and 4000 characters for a task's title and goal are kept by the server (harness/tasks.ts).
alter table public.agent_tasks drop constraint if exists agent_tasks_title_check;
alter table public.agent_tasks add constraint agent_tasks_title_check check (char_length(title) between 1 and 1000);
alter table public.agent_tasks drop constraint if exists agent_tasks_goal_check;
alter table public.agent_tasks add constraint agent_tasks_goal_check check (char_length(goal) between 1 and 24000);
