const posUrl = process.env.POS_URL
const posKey = process.env.POS_KEY
const dstUrl = process.env.DST_URL
const dstKey = process.env.DST_KEY

async function fetchAll(base, key, table) {
  const rows = []
  let from = 0
  const page = 1000
  while (true) {
    const res = await fetch(`${base}/rest/v1/${table}?select=*&offset=${from}&limit=${page}`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
    })
    if (!res.ok) {
      const t = await res.text()
      if (res.status === 404 || /does not exist|PGRST/i.test(t)) return null
      throw new Error(`${table} fetch ${res.status}: ${t}`)
    }
    const batch = await res.json()
    rows.push(...batch)
    if (batch.length < page) break
    from += page
  }
  return rows
}

async function insertAll(base, key, table, rows) {
  if (!rows?.length) return 0
  const chunk = 100
  let n = 0
  for (let i = 0; i < rows.length; i += chunk) {
    const part = rows.slice(i, i + chunk)
    const res = await fetch(`${base}/rest/v1/${table}`, {
      method: 'POST',
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify(part),
    })
    if (!res.ok) throw new Error(`${table} insert ${res.status}: ${await res.text()}`)
    n += part.length
  }
  return n
}

const tables = [
  'businesses',
  'pos_settings',
  'staff',
  'staff_sessions',
  'products',
  'cash_shifts',
  'sales',
  'sale_items',
  'stock_movements',
  'audit_events',
  'billing_subscriptions',
  'billing_events',
]

for (const table of tables) {
  const rows = await fetchAll(posUrl, posKey, table)
  if (rows === null) {
    console.log('skip missing', table)
    continue
  }
  const n = await insertAll(dstUrl, dstKey, table, rows)
  console.log(`${table}: ${rows.length} inserted ${n}`)
}
