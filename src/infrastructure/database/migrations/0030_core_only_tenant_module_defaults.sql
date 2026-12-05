BEGIN;

CREATE OR REPLACE FUNCTION public.initialize_core_tenant_modules() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
  previous_tenant_id text;
BEGIN
  previous_tenant_id := current_setting('app.current_tenant_id', true);
  PERFORM set_config('app.current_tenant_id', NEW.id::text, true);

  INSERT INTO public.tenant_modules (tenant_id, module_id, enabled, enabled_at)
  SELECT NEW.id, m.id, true, NOW()
  FROM public.modules m
  WHERE m.is_core = true
  ON CONFLICT (tenant_id, module_id) DO UPDATE
  SET
    enabled = true,
    enabled_at = NOW(),
    disabled_at = NULL,
    disabled_by = NULL;

  IF previous_tenant_id IS NULL THEN
    RESET app.current_tenant_id;
  ELSE
    PERFORM set_config('app.current_tenant_id', previous_tenant_id, true);
  END IF;

  RETURN NEW;
END;
$$;

COMMIT;
