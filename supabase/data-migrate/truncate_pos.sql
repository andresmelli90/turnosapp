truncate table
  public.billing_events,
  public.billing_subscriptions,
  public.audit_events,
  public.sale_items,
  public.sales,
  public.stock_movements,
  public.cash_shifts,
  public.products,
  public.staff_sessions,
  public.staff,
  public.pos_settings,
  public.businesses
restart identity cascade;
