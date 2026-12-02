-- First-party OAuth 2.1 storage for Trove MCP on Neon.
-- Raw authorization codes and bearer tokens are never stored; only SHA-256 hashes.

create table if not exists public.mcp_oauth_clients (
  client_id text primary key,
  client_name text not null,
  redirect_uris text[] not null,
  created_at timestamptz not null default now()
);

create table if not exists public.mcp_oauth_codes (
  id text primary key,
  client_id text not null,
  client_name text not null,
  redirect_uri text not null,
  scope text not null,
  state text,
  resource text,
  code_challenge text not null,
  code_challenge_method text not null default 'S256',
  user_id uuid,
  code_hash text unique,
  approved_at timestamptz,
  used_at timestamptz,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
