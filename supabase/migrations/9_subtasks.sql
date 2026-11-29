-- Subtasks: a checklist of small steps inside a task.
--
-- This is a NEW table. It does not change the tasks table, so the existing app keeps
-- working exactly as before. Each subtask belongs to one task (task_id) and one user
-- (user_id). Deleting a task deletes its subtasks too (on delete cascade).
create table public.subtasks (
  subtask_id uuid default gen_random_uuid() primary key,
  task_id uuid not null references public.tasks (task_id) on delete cascade,
  -- auth.uid() is the signed-in user, so the app doesn't have to send user_id.
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  done boolean not null default false,
  -- Order of the subtasks in the checklist (0, 1, 2, ...).
  position integer not null default 0,
  -- 'manual' = typed in by the user; 'ai' = suggested by OpenAI (used by a later feature).
  source text not null default 'manual' check (source in ('manual', 'ai')),
  created_at timestamp with time zone default timezone('utc'::text, now())
);

-- Row Level Security: a user can only see and change their own subtasks, and can only
-- add a subtask to a task that is theirs.
alter table public.subtasks enable row level security;

create policy "Users can CRUD own subtasks"
on public.subtasks for all
using (auth.uid() = user_id)
with check (
  auth.uid() = user_id
  and exists (
    select 1 from public.tasks t
    where t.task_id = subtasks.task_id and t.user_id = auth.uid()
  )
);

-- List a task's subtasks quickly, in order.
create index idx_subtasks_task_position on public.subtasks (task_id, position);
