BEGIN;

DROP INDEX IF EXISTS public.idx_user_branch_access_tenant_user;
CREATE INDEX idx_user_branch_access_tenant_user
  ON public.user_branch_access USING btree (tenant_id, user_id);

COMMIT;
