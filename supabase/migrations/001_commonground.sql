-- =============================================================================
-- CommonGround Canonical PostgreSQL Schema (001_commonground.sql)
-- Reference: docs/sdd/03_ARCHITECTURE_AND_DATA_SPEC.md §3 (ARC-03)
--
-- Contains:
--   - 8 Domain Tables : projects, agents, tasks, contracts, contract_versions,
--                       changes, analyses, change_recipients
--   - 3 Ops Tables    : credentials, mutation_keys, audit_events
--   - 4 Required Unique Indexes:
--       1. one_approved_change_per_contract
--       2. one_recipient_per_agent
--       3. idempotency_scope
--       4. ordered_project_events
--   - Immutability triggers on contract_versions and audit_events
--   - Strict RLS enabled on all 11 tables (direct anon/authenticated access denied)
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Domain Tables (8)
-- -----------------------------------------------------------------------------

create table if not exists public.projects (
  id text primary key,
  name text not null,
  approval_policy text not null default 'manual'
    check (approval_policy in ('manual', 'auto')),
  context_revision bigint not null default 1 check (context_revision >= 1),
  last_event_seq bigint not null default 0 check (last_event_seq >= 0),
  demo boolean not null default false,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.agents (
  id text primary key,
  project_id text not null references public.projects (id) on delete cascade,
  display_name text not null,
  scope text not null default '',
  program text,
  demo_role boolean not null default false,
  -- Explicit activity only; never inferred online presence
  last_seen_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.tasks (
  id text primary key,
  project_id text not null references public.projects (id) on delete cascade,
  owner_agent_id text not null references public.agents (id) on delete restrict,
  revision integer not null default 1 check (revision >= 1),
  title text not null,
  description text not null default '',
  references_declared boolean not null default false,
  contract_refs jsonb not null default '[]'::jsonb,
  snippets jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.contracts (
  id text primary key,
  project_id text not null references public.projects (id) on delete cascade,
  intent_type text not null default 'API_CONTRACT'
    check (intent_type in ('API_CONTRACT', 'REQUIREMENT')),
  key text not null,
  name text not null,
  active_version_id text,
  revision integer not null default 1 check (revision >= 1),
  last_activated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint contracts_project_key_unique unique (project_id, key)
);

create table if not exists public.contract_versions (
  id text primary key,
  project_id text not null references public.projects (id) on delete cascade,
  contract_id text not null references public.contracts (id) on delete cascade,
  version_no integer not null check (version_no >= 1),
  parent_version_id text references public.contract_versions (id) on delete restrict,
  body jsonb not null,
  body_hash text not null,
  author_id text,
  created_by_change_id text,
  created_at timestamptz not null default now(),
  constraint contract_versions_contract_version_unique unique (contract_id, version_no)
);

alter table public.contracts
  drop constraint if exists contracts_active_version_fk;
alter table public.contracts
  add constraint contracts_active_version_fk
  foreign key (active_version_id)
  references public.contract_versions (id)
  on delete restrict
  deferrable initially deferred;

create table if not exists public.changes (
  id text primary key,
  project_id text not null references public.projects (id) on delete cascade,
  contract_id text not null references public.contracts (id) on delete cascade,
  title text not null,
  proposer_agent_id text,
  base_version_id text not null references public.contract_versions (id) on delete restrict,
  proposed_body jsonb not null,
  proposed_body_hash text not null,
  revision integer not null default 1 check (revision >= 1),
  proposal_revision integer not null default 1 check (proposal_revision >= 1),
  reason text not null default '',
  status text not null default 'draft'
    check (status in ('draft', 'analyzed', 'approved', 'activated', 'rejected', 'cancelled')),
  latest_analysis_id text,
  approved_version_id text references public.contract_versions (id) on delete restrict,
  approved_analysis_id text,
  approved_context_revision bigint,
  decided_by text check (decided_by in ('human', 'auto_policy')),
  activated_by text check (activated_by in ('human', 'auto_policy')),
  decision_reason text,
  created_at timestamptz not null default now(),
  approved_at timestamptz,
  activated_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.analyses (
  id text primary key,
  project_id text not null references public.projects (id) on delete cascade,
  change_id text not null references public.changes (id) on delete cascade,
  state text not null default 'running'
    check (state in ('idle', 'running', 'succeeded', 'failed', 'stale')),
  snapshot jsonb not null,
  input_hash text not null,
  result jsonb,
  model text,
  error_code text,
  error_message text,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);

create table if not exists public.change_recipients (
  id text primary key,
  project_id text not null references public.projects (id) on delete cascade,
  change_id text not null references public.changes (id) on delete cascade,
  agent_id text not null references public.agents (id) on delete restrict,
  required boolean not null default true,
  status text not null default 'pending'
    check (status in ('pending', 'acknowledged', 'in_progress', 'blocked', 'reported', 'confirmed')),
  revision integer not null default 1 check (revision >= 1),
  task_ids jsonb not null default '[]'::jsonb,
  request_snapshot text not null default '',
  acknowledged_at timestamptz,
  acknowledged_version integer,
  report jsonb,
  report_hash text,
  confirmed_report_hash text,
  confirmed_at timestamptz,
  confirmed_by text check (confirmed_by in ('human', 'auto_policy')),
  review_note text,
  blocked_reason text,
  handshake jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 2. Operations Tables (3)
-- -----------------------------------------------------------------------------

create table if not exists public.credentials (
  id text primary key,
  project_id text not null references public.projects (id) on delete cascade,
  actor_id text not null,
  agent_id text references public.agents (id) on delete cascade,
  role text not null check (role in ('owner', 'agent')),
  -- Server-side HMAC-SHA256 hex digest only; raw tokens are never stored
  token_hash text not null unique,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  constraint credentials_agent_role_check check (
    (role = 'owner' and agent_id is null) or
    (role = 'agent' and agent_id is not null)
  )
);

create table if not exists public.mutation_keys (
  project_id text not null references public.projects (id) on delete cascade,
  actor_id text not null,
  operation text not null,
  key text not null,
  request_hash text not null,
  result_ref text,
  response_payload jsonb,
  state text not null default 'in_progress'
    check (state in ('in_progress', 'completed', 'failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.audit_events (
  id text primary key,
  project_id text not null references public.projects (id) on delete cascade,
  event_seq bigint not null check (event_seq >= 1),
  actor_id text not null,
  entity_type text not null,
  entity_id text not null,
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,
  simulated boolean not null default false,
  created_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 3. Required Unique Indexes (ARC-03 / development.md §7.2)
-- -----------------------------------------------------------------------------

create unique index if not exists one_approved_change_per_contract
  on public.changes (project_id, contract_id)
  where status = 'approved';

create unique index if not exists one_recipient_per_agent
  on public.change_recipients (change_id, agent_id);

create unique index if not exists idempotency_scope
  on public.mutation_keys (project_id, actor_id, operation, key);

create unique index if not exists ordered_project_events
  on public.audit_events (project_id, event_seq);

-- -----------------------------------------------------------------------------
-- 4. Supporting Query Indexes (Project-Scoped Access Patterns)
-- -----------------------------------------------------------------------------

create index if not exists idx_agents_project
  on public.agents (project_id);

create index if not exists idx_tasks_project_owner
  on public.tasks (project_id, owner_agent_id);

create index if not exists idx_contracts_project
  on public.contracts (project_id);

create index if not exists idx_contract_versions_project_contract
  on public.contract_versions (project_id, contract_id, version_no desc);

create index if not exists idx_changes_project_status
  on public.changes (project_id, status);

create index if not exists idx_analyses_project_change
  on public.analyses (project_id, change_id, started_at desc);

create index if not exists idx_recipients_project_agent_status
  on public.change_recipients (project_id, agent_id, status);

create index if not exists idx_credentials_project
  on public.credentials (project_id);

-- -----------------------------------------------------------------------------
-- 5. Append-Only Immutability Triggers (contract_versions & audit_events)
-- -----------------------------------------------------------------------------

create or replace function public.cg_prevent_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'Table %.% is immutable (% is forbidden)', tg_table_schema, tg_table_name, tg_op;
end;
$$;

drop trigger if exists trg_contract_versions_immutable on public.contract_versions;
create trigger trg_contract_versions_immutable
  before update or delete on public.contract_versions
  for each row execute function public.cg_prevent_mutation();

drop trigger if exists trg_audit_events_immutable on public.audit_events;
create trigger trg_audit_events_immutable
  before update or delete on public.audit_events
  for each row execute function public.cg_prevent_mutation();

-- -----------------------------------------------------------------------------
-- 6. Row-Level Security (RLS) — Deny Direct anon / authenticated Access
--    All reads and mutations must flow through server-side service role + AuthContext.
-- -----------------------------------------------------------------------------

do $$
declare
  tbl text;
  tables text[] := array[
    'projects',
    'agents',
    'tasks',
    'contracts',
    'contract_versions',
    'changes',
    'analyses',
    'change_recipients',
    'credentials',
    'mutation_keys',
    'audit_events'
  ];
begin
  foreach tbl in array tables loop
    execute format('alter table public.%I enable row level security;', tbl);
    execute format('drop policy if exists deny_anon_authenticated on public.%I;', tbl);
    execute format(
      'create policy deny_anon_authenticated on public.%I as restrictive for all to anon, authenticated using (false) with check (false);',
      tbl
    );
  end loop;
end;
$$;

revoke all on all tables in schema public from anon, authenticated;
revoke all on all functions in schema public from anon, authenticated;

commit;
