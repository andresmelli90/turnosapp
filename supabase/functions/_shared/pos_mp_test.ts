import {
  checkoutUrlFromPreapproval,
  eventIdForWebhook,
  mapMpStatus,
  periodEndsAtFromPreapproval,
} from "./mp.ts"

function assertEqual(actual: unknown, expected: unknown, label: string) {
  if (actual !== expected) {
    throw new Error(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`)
  }
}

assertEqual(mapMpStatus("authorized"), "authorized", "authorized")
assertEqual(mapMpStatus("ACTIVE"), "authorized", "active alias")
assertEqual(mapMpStatus("paused"), "paused", "paused")
assertEqual(mapMpStatus("cancelled"), "cancelled", "cancelled")
assertEqual(mapMpStatus("canceled"), "cancelled", "canceled alias")
assertEqual(mapMpStatus("pending"), "pending", "pending")

assertEqual(
  eventIdForWebhook({ topic: "subscription_preapproval", id: 1, dataId: "abc" }),
  "subscription_preapproval:1:abc",
  "event id",
)

const ends = periodEndsAtFromPreapproval({
  next_payment_date: "2030-01-15T12:00:00.000Z",
})
assertEqual(ends.startsWith("2030-01-15"), true, "period ends from next_payment_date")

const url = checkoutUrlFromPreapproval(
  { init_point: "https://www.mercadopago.com.ar/x", sandbox_init_point: "https://sandbox.mercadopago.com.ar/y" },
  true,
)
assertEqual(url, "https://sandbox.mercadopago.com.ar/y", "sandbox checkout url")

console.log("mp_test: ok")
