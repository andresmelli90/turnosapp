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