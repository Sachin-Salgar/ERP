BEGIN;

UPDATE public.modules
SET is_core = false
WHERE code = 'hr';

COMMIT;
