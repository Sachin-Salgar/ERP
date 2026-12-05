BEGIN;

ALTER TABLE public.hr_employee_sequences
  ALTER COLUMN last_number TYPE numeric
  USING last_number::numeric;

ALTER TABLE public.hr_employee_sequences
  ADD CONSTRAINT ck_hr_employee_sequences_last_number_valid
  CHECK (
    last_number >= 0
    AND last_number < 'Infinity'::numeric
    AND last_number = trunc(last_number)
  );

COMMIT;
