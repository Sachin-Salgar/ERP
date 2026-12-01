CREATE UNIQUE INDEX IF NOT EXISTS uq_customer_contact_tenant_email
    ON public.customer_contacts (tenant_id, email)
    WHERE email IS NOT NULL;
