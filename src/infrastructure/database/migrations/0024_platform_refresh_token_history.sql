-- Keep platform refresh-token replay history separate from tenant-scoped history.
-- Platform sessions have no tenant_id and are accessed only through the platform executor.
CREATE TABLE public.platform_refresh_token_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES public.user_sessions(id) ON DELETE CASCADE,
  identity_id uuid NOT NULL REFERENCES public.identities(id) ON DELETE CASCADE,
  token_hash varchar(255) NOT NULL,
  replaced_by_hash varchar(255),
  consumed_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT platform_refresh_token_history_session_token_unique UNIQUE (session_id, token_hash)
);

CREATE INDEX platform_refresh_token_history_identity_idx
  ON public.platform_refresh_token_history (identity_id, consumed_at DESC);

REVOKE ALL ON TABLE public.platform_refresh_token_history FROM PUBLIC;
GRANT SELECT, INSERT ON TABLE public.platform_refresh_token_history TO erp_platform_executor;

-- Permit the platform executor to revoke only platform session lifecycle fields.
GRANT UPDATE (is_active, revoked_at, termination_reason, version)
  ON TABLE public.user_sessions TO erp_platform_executor;
