import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useBudgetyar } from '../playground/composables/useBudgetyar'
import { usePrivacy } from '../playground/composables/usePrivacy'

const app = useBudgetyar()

beforeEach(() => {
  app.transactions.value = []
  app.budgets.value = []
  app.installments.value = []
  app.creditAdjustments.value = {}
  app.debts.value = []
  app.recurringItems.value = []
  vi.stubGlobal('window', { confirm: vi.fn(() => true), setTimeout: vi.fn() })
  const privacy = usePrivacy()
  if (privacy.amountsHidden.value) privacy.toggleAmounts()
})

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('linked payment ledgers', () => {
  it('preserves the occurrence on edit, and reopens it on deletion', () => {
    const due = '1404/01/01'
    const item = {
      id: 'recurrence', title: 'اشتراک', type: 'expense' as const, amount: 100,
      frequency: 'monthly' as const, startDate: due, endDate: due, isSubscription: true,
      isActive: true, reminderDaysBefore: 0, createdAt: due, updatedAt: due,
    }
    app.recurringItems.value = [item]
    expect(app.projectedEndOfMonthBalance.value).toBe(-100)
    app.markRecurringItemPaid(item, due)
    const payment = app.transactions.value[0]!
    expect(payment).toMatchObject({ date: app.todayKey.value, sourceDate: due })
    expect(app.projectedEndOfMonthBalance.value).toBe(-100)
    app.editTransaction(payment)
    app.form.amount = 120
    app.saveTransaction()
    expect(app.transactions.value[0]).toMatchObject({ amount: 120, sourceType: 'recurring', sourceId: item.id, sourceDate: due })
    expect(app.getRecurringNextDueDate(app.recurringItems.value[0]!)).toBe('')
    app.removeTransaction(payment.id)
    expect(app.getRecurringNextDueDate(app.recurringItems.value[0]!)).toBe(due)
    expect(app.projectedEndOfMonthBalance.value).toBe(-100)
  })

  it('gives two recorded occurrences separate transaction IDs in the same millisecond', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1000)
    const due = '1404/01/01'
    const item = {
      id: 'recurrence', title: 'اشتراک', type: 'expense' as const, amount: 100,
      frequency: 'monthly' as const, startDate: due, endDate: '1404/02/01', isSubscription: true,
      isActive: true, reminderDaysBefore: 0, createdAt: due, updatedAt: due,
    }
    app.recurringItems.value = [item]
    app.markRecurringItemPaid(item, due)
    app.markRecurringItemPaid(item, '1404/02/01')
    expect(app.transactions.value.map(({ id }) => id)).toEqual([1001, 1000])
    app.removeTransaction(1001)
    expect(app.transactions.value.map(({ id }) => id)).toEqual([1000])
  })

  it('updates the current debt balance on payment edits and restores it on deletion', () => {
    const debt = {
      id: 'debt', type: 'loan' as const, title: 'بدهی', principalAmount: 1000,
      remainingAmount: 1000, minimumMonthlyPayment: 100, priority: 'medium' as const,
      isActive: true, createdAt: app.todayKey.value, updatedAt: app.todayKey.value,
    }
    app.debts.value = [debt]
    app.recordDebtPayment(debt, 600)
    app.recordDebtPayment(debt, 500)
    expect(app.transactions.value).toHaveLength(1)
    expect(app.debts.value[0]?.remainingAmount).toBe(400)
    const payment = app.transactions.value[0]!
    app.editTransaction(payment)
    app.form.amount = 700
    app.saveTransaction()
    expect(app.debts.value[0]?.remainingAmount).toBe(300)
    expect(app.transactions.value[0]?.sourceId).toBe(debt.id)
    app.removeTransaction(payment.id)
    expect(app.debts.value[0]?.remainingAmount).toBe(1000)
    expect(app.cashBeforeCreditPayment.value).toBe(0)
  })
})
