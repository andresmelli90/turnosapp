# Niva — base unificada (POS + Turnos)

**Proyecto canónico:** `tyjyffdndinwrmzjtfvu` (ex “andresmelli90's Project” / Turnos)

Ambos frontends apuntan al mismo `VITE_SUPABASE_URL` / anon key.

## Qué hay en la DB

| Dominio | Tablas |
|---------|--------|
| Turnos | `tenants`, `stations`, `services`, `schedules`, `appointments`, … |
| POS | `businesses`, `staff`, `products`, `sales`, `billing_*`, … |
| Facturación | `emitters`, `afip_credentials`, `customers`, `invoices`, `invoice_items` + columna `tenants.afip_environment` |
| Gastos | `expense_categories`, `expenses`, `expense_recurring`, `expense_budgets` (+ Storage `expense-receipts`) |
| Bridge | `niva_orgs`, `niva_org_products` (vínculo opcional comercio ↔ productos) |

`businesses` (POS) y `tenants` (Turnos/Facturación/Gastos) siguen separados; se vinculan vía `niva_orgs`.
Facturación y Gastos **reutilizan** `tenants` de Turnos (no crean otra tabla de comercios).

## Edge Functions

| Función | Producto |
|---------|----------|
| `turnos-mp-webhook` | Turnos (señas / pagos cliente) |
| `pos-mp-webhook` | POS (suscripción SaaS Pro) |
| `create-deposit-preference`, `confirm-mp-payment`, `mp-oauth-*` | Turnos |
| `create-mp-subscription`, `cancel-mp-subscription`, `sync-mp-subscription`, `reset-staff-pin` | POS |
| `send-appointment-email`, `send-reminders` | Turnos |
| `emit-invoice`, `afip-auth-setup`, `send-invoice-email` | Facturación |

### Mercado Pago — URLs a actualizar

- **Turnos (Pagos):**  
  `https://tyjyffdndinwrmzjtfvu.supabase.co/functions/v1/turnos-mp-webhook`
- **POS (Suscripciones):**  
  `https://tyjyffdndinwrmzjtfvu.supabase.co/functions/v1/pos-mp-webhook?secret=TU_POS_MP_WEBHOOK_SECRET`

### Secrets POS a setear en este proyecto

```bash
npx supabase secrets set \
  MP_ACCESS_TOKEN=... \
  MP_BACK_URL=https://TU_POS_URL \
  MP_TRANSACTION_AMOUNT=9990 \
  MP_SANDBOX=true \
  POS_MP_WEBHOOK_SECRET=... \
  RESEND_FROM="NivaPOS <onboarding@resend.dev>"
```

`MP_WEBHOOK_SECRET` queda para **Turnos**. `POS_MP_WEBHOOK_SECRET` es solo POS.

`RESEND_API_KEY` ya puede existir (compartido).

## Proyecto viejo POS

`gqfuuauodtfjnenmtsft` (Punto-Venta) quedó como backup. Tras validar prod, se puede pausar/archivar para liberar el slot de Supabase (staging).

## Migraciones aplicadas

- `20261211120000_pos_schema.sql` — schema POS 001–025
- `20261211120100_niva_orgs.sql` — bridge orgs
- Datos POS migrados (businesses, staff, products, sales, billing, …)
