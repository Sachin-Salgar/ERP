ALTER TABLE public.sales_invoices
    ADD COLUMN invoice_date date,
    ADD COLUMN payment_terms character varying(64),
    ADD COLUMN due_date date;

ALTER TABLE public.sales_invoices
    ADD CONSTRAINT check_sales_invoice_payment_term_snapshot
    CHECK (
        (invoice_date IS NULL AND payment_terms IS NULL AND due_date IS NULL AND status <> 'ISSUED')
        OR
        (invoice_date IS NOT NULL AND payment_terms IS NOT NULL AND due_date IS NOT NULL AND due_date >= invoice_date)
    ) NOT VALID;

ALTER TABLE public.customer_tax_payment_terms
    ADD CONSTRAINT check_customer_tax_payment_terms_credit_days_max
    CHECK (credit_days IS NULL OR credit_days <= 365) NOT VALID;
