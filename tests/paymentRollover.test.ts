import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useBudgetyar, type InstallmentPlan } from '../playground/composables/useBudgetyar'

import { usePrivacy } from '../playground/composables/usePrivacy'

const app = useBudgetyar()
const privacy = usePrivacy()
const originalDate = { ...app.currentJalaliDate }

beforeEach(() => {
  Object.assign(app.currentJalaliDate, { year: 1405, month: 6, day: 31 })
  app.transactions.value = [{ id: 1, type: 'income', title: 'درآمد', amount: 1000, date: '1405/06/01' }]
  app.installments.value = []
  app.budgets.value = []
  app.creditAdjustments.value = {}
  vi.stubGlobal('window', { confirm: vi.fn(() => true), setTimeout: vi.fn() })
  if (privacy.amountsHidden.value) privacy.toggleAmounts()
})
afterEach(() => {
  Object.assign(app.currentJalaliDate, originalDate)
  vi.unstubAllGlobals()
})

describe('month-end credit and installment balance', () => {
  it('carries credit forward, keeps expenses in their own month and settles only once', () => {
    app.transactions.value.push({ id: 2, type: 'expense', title: 'خرید', amount: 300, date: app.todayKey.value, paymentMethod: 'credit' })
    expect(app.totalExpense.value).toBe(300)
    expect(app.balanceAfterCreditPayment.value).toBe(700)
    Object.assign(app.currentJalaliDate, { month: 7, day: 1 })
    expect(app.totalExpense.value).toBe(0)
    expect(app.monthlySavings.value).toBe(0)
    expect(app.overdueCreditExpense.value).toBe(300)
    expect(app.cashBeforeCreditPayment.value).toBe(1000)
    expect(app.flexibleAfterCommitments.value).toBe(700)

    expect(app.recordCreditPayment('1405/06', '۱۰۰')).toBe(true)
    expect(app.creditExpense.value).toBe(200)
    expect(app.cashBeforeCreditPayment.value).toBe(900)
    expect(app.balanceAfterCreditPayment.value).toBe(700)
    expect(app.totalExpense.value).toBe(0)
    expect(app.monthlyTrendPoints.value.at(-2)?.expense).toBe(300)
    expect(app.recordCreditPayment('1405/06', '۲۰۱')).toBe(false)

    app.removeTransaction(app.transactions.value[0]!.id)
    expect(app.cashBeforeCreditPayment.value).toBe(1000)
    expect(app.creditExpense.value).toBe(300)
    expect(app.balanceAfterCreditPayment.value).toBe(700)
  })

  it('moves an overdue credit-funded installment from the commitment into the credit ledger once', () => {
    const plan: InstallmentPlan = {
      id: 9, title: 'قسط', amount: 200, category: 'other', startDate: '1405/06/01',
      dueDay: 25, totalCount: 1, paidCount: 0, paymentMethod: 'credit',
    }
    app.installments.value = [plan]
    Object.assign(app.currentJalaliDate, { month: 7, day: 1 })
    expect(app.commitmentInstallmentDue.value).toBe(200)
    expect(app.balanceAfterCommitments.value).toBe(800)
    expect(app.payInstallment(plan)).toBe(true)
    expect(app.transactions.value[0]).toMatchObject({ date: '1405/07/01', sourceDate: '1405/06/25' })
    expect(app.commitmentInstallmentDue.value).toBe(0)
    expect(app.creditExpense.value).toBe(200)
    expect(app.balanceAfterCommitments.value).toBe(800)

    app.undoInstallmentPayment(plan.id, 0)
    expect(app.creditExpense.value).toBe(0)
    expect(app.commitmentInstallmentDue.value).toBe(200)
    expect(app.balanceAfterCommitments.value).toBe(800)
  })

  it('retains and forecasts a legacy future-dated installment as one obligation', () => {
    Object.assign(app.currentJalaliDate, { month: 7, day: 1 })
    app.installments.value = [{
      id: 9, title: 'قسط', amount: 200, category: 'other', startDate: '1405/07/01',
      dueDay: 5, totalCount: 1, paidCount: 1, paidIndexes: [0], paymentMethod: 'cash',
    }]
    app.transactions.value.push({
      id: 2, type: 'expense', title: 'قسط', amount: 200, date: '1405/07/05', paymentMethod: 'cash',
      sourceType: 'installment', sourceId: '9', sourceDate: '1405/07/05', installmentIndex: 0,
    })
    expect(app.installmentMonthlySchedule.value[0]?.items[0]).toMatchObject({
      isPaid: false, scheduledPaymentDate: '1405/07/05',
    })
    expect(app.installmentSummaries.value[0]).toMatchObject({ paidCount: 0, status: 'scheduled' })
    expect(app.balanceAfterCommitments.value).toBe(800)
    expect(app.projectedEndOfMonthBalance.value).toBe(800)
    expect(app.totalExpense.value).toBe(0)
    Object.assign(app.currentJalaliDate, { day: 5 })
    expect(app.commitmentInstallmentDue.value).toBe(0)
    expect(app.balanceAfterCommitments.value).toBe(800)
    expect(app.totalExpense.value).toBe(200)
  })
})
