export function resolveServiceDeposit(tenant, service) {
  if (!tenant || !service) {
    return { required: false, amount: 0, mode: "inherit" };
  }

  const mode =
    service.require_deposit === true
      ? "required"
      : service.require_deposit === false
      ? "disabled"
      : "inherit";

  const isRequired =
    mode === "required" ? true : mode === "disabled" ? false : Boolean(tenant.require_deposit);

  if (!isRequired) {
    return { required: false, amount: 0, mode };
  }

  const serviceAmount = Number(service.deposit_amount ?? 0);
  const tenantAmount = Number(tenant.default_deposit_amount ?? 0);
  const amount = serviceAmount > 0 ? serviceAmount : tenantAmount;

  return {
    required: amount > 0,
    amount,
    mode,
  };
}

/** Métodos de seña habilitados para el comercio (vista pública o admin). */
export function resolveDepositMethods(tenant) {
  const mp = Boolean(tenant?.deposit_mp_available ?? tenant?.mp_connected_at);
  const alias =
    Boolean(tenant?.alias_transfer_enabled) &&
    Boolean(String(tenant?.transfer_alias ?? "").trim());
  return {
    mp,
    alias,
    any: mp || alias,
    both: mp && alias,
    only: mp && !alias ? "mercadopago" : alias && !mp ? "alias" : null,
  };
}