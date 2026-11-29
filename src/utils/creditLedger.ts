import { parseJalaliInput } from './jalali'

export interface CreditLedgerTransaction {
  type: 'income' | 'expense'
  amount: number
  date: string
  paymentMethod?: string
  sourceType?: string
  sourceId?: string
}

export interface CreditMonth {
  month: string
  purchases: number
  paid: number
  remaining: number
}

export interface AdjustedCreditMonth extends CreditMonth {
  ignored: number
}

export function applyCreditAdjustments(months: CreditMonth[], adjustments: Record<string, number>): AdjustedCreditMonth[] {
  return months.map((month) => {
    const amount = adjustments[month.month]
    const ignored = Number.isFinite(amount) ? Math.min(month.remaining, Math.max(0, amount)) : 0
    return { ...month, ignored, remaining: month.remaining - ignored }
  })
}

export function getCreditLedger<T extends CreditLedgerTransaction>(transactions: T[]) {
  const months = new Map<string, CreditMonth>()
  const unapplied: Array<{ payment: T; amount: number }> = []
  const entries = transactions.flatMap((item) => {
    if (item.type !== 'expense' || !Number.isFinite(item.amount) || item.amount <= 0
      || (item.sourceType !== 'credit-payment' && item.paymentMethod !== 'credit')) return []
    const parsed = parseJalaliInput(item.date)
    if (!parsed) return []
    const month = `${parsed.year}/${String(parsed.month).padStart(2, '0')}`
    return [{ item, month, day: parsed.day }]
  }).sort((a, b) => a.month.localeCompare(b.month) || a.day - b.day || priority(a.item) - priority(b.item))

  for (const { item, month } of entries) {
    if (item.sourceType !== 'credit-payment') {
      const row = months.get(month) ?? { month, purchases: 0, paid: 0, remaining: 0 }
      row.purchases += item.amount
      row.remaining += item.amount
      months.set(month, row)
      continue
    }

    // Unlinked legacy payments reduce their own month first, then older months.
    // Explicit links never spill into another bill, even if their purchases were removed.
    const matching = months.get(item.sourceId || month)
    const candidates = item.sourceId
      ? [matching]
      : [matching, ...[...months.values()].filter((row) => row.month !== month)]
    let amount = item.amount
    for (const row of candidates) {
      if (!row || row.remaining <= 0) continue
      const applied = Math.min(amount, row.remaining)
      row.paid += applied
      row.remaining -= applied
      amount -= applied
      if (amount <= 0) break
    }
    if (amount > 0) unapplied.push({ payment: item, amount })
  }

  return { months: [...months.values()], unapplied }
}

function priority(transaction: CreditLedgerTransaction) {
  if (transaction.sourceType !== 'credit-payment') return 0
  return transaction.sourceId ? 1 : 2
}

export function getCreditMonths(transactions: CreditLedgerTransaction[]): CreditMonth[] {
  return getCreditLedger(transactions).months
}
