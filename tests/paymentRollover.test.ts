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

it('counts installments across Nowruz and transfers a credit-funded installment to its bill once', () => {
  Object.assign(app.currentJalaliDate, { year: 1403, month: 12, day: 30 })
  const plan: InstallmentPlan = {
    id: 33, title: 'plan', amount: 200, category: 'other', startDate: '1403/12/01',
    dueDay: 31, totalCount: 2, paidCount: 0, paymentMethod: 'credit',
  }
  app.installments.value = [plan]
  expect(app.installmentMonthlySchedule.value.map((month) => month.items[0]?.dueDate)).toEqual(['1403/12/30', '1404/01/31'])
  expect(app.totalDebtRemaining.value).toBe(400)
  expect(app.monthlyDebtPayments.value).toBe(200)
  app.payInstallment(plan)
  expect(app.monthlyDebtPayments.value).toBe(200)
  expect(app.totalDebtRemaining.value).toBe(400)
  Object.assign(app.currentJalaliDate, { year: 1404, month: 1, day: 1 })
  expect(app.recordCreditPayment('1403/12', '80')).toBe(true)
  expect(app.totalDebtRemaining.value).toBe(320)
  expect(app.totalExpense.value).toBe(0)
  expect(app.commitmentInstallmentDue.value).toBe(200)
})

it.each([
  ['cash', '1405/07/01', 600],
  ['credit', '1405/07/01', 600],
  ['credit', '1405/07/15', 600],
  ['cash', '1405/08/01', 900],
] as const)('matches a simulated %s purchase dated %s to the posted forecast', (paymentMethod, date, expected) => {
  Object.assign(app.currentJalaliDate, { month: 7, day: 1 })
  app.budgets.value = [{ category: 'other', budget: 100 }]
  Object.assign(app.purchaseForm, { amount: 400, date, paymentMethod })
  const impact = app.purchaseDecision.value.cashflowImpact
  expect(impact.projectedBalanceAfter).toBe(expected)
  app.createPurchaseTransaction()
  expect(app.projectedEndOfMonthBalance.value).toBe(impact.projectedBalanceAfter)
  expect(app.safeDailySpend.value).toBe(impact.safeDailySpendAfter)
  expect(app.safeDailySpend.value).toBe(date.startsWith('1405/07') ? 20 : 33)
})

it('reserves the unpaid monthly debt payment and caps the next month at the remaining debt', () => {
  Object.assign(app.currentJalaliDate, { month: 7, day: 1 })
  const debt = {
    id: 'loan', title: 'loan', type: 'loan' as const, remainingAmount: 150, principalAmount: 150,
    minimumMonthlyPayment: 100, dueDay: 15, isActive: true, priority: 'medium' as const,
    createdAt: app.todayKey.value, updatedAt: app.todayKey.value,
  }
  app.debts.value = [debt]
  try {
    expect(app.balanceAfterCommitments.value).toBe(900)
    app.recordDebtPayment(debt, 60)
    expect(app.balanceAfterCommitments.value).toBe(900)
    expect(app.projectedEndOfMonthBalance.value).toBe(900)
    expect(app.monthlyDebtPayments.value).toBe(100)
    app.recordDebtPayment(debt, 40)
    Object.assign(app.currentJalaliDate, { month: 8 })
    expect(app.monthlyDebtPayments.value).toBe(50)
    expect(app.balanceAfterCommitments.value).toBe(850)
    app.recordDebtPayment(debt, 50)
    Object.assign(app.currentJalaliDate, { month: 9 })
    expect(app.monthlyDebtPayments.value).toBe(0)
    expect(app.balanceAfterCommitments.value).toBe(850)
  } finally {
    app.debts.value = []
  }
})

it('carries a missed minimum across Nowruz without accumulating optional extra payments', () => {
  Object.assign(app.currentJalaliDate, { year: 1404, month: 1, day: 1 })
  app.debts.value = [{
    id: 'loan', title: 'loan', type: 'loan', principalAmount: 500, remainingAmount: 500,
    minimumMonthlyPayment: 100, extraMonthlyPayment: 20, dueDay: 15,
    createdAt: '1403/12/01', updatedAt: '1403/12/01', priority: 'medium', isActive: true,
  }]
  try {
    expect(app.monthlyDebtPayments.value).toBe(220)
    expect(app.cashflowForecastDays.value[0]?.expense).toBe(100)
    expect(app.cashflowForecastDays.value[14]?.expense).toBe(120)
    app.recordDebtPayment(app.debts.value[0]!, 70)
    expect(app.cashflowForecastDays.value[0]?.expense).toBe(30)
    expect(app.monthlyDebtPayments.value).toBe(220)
  } finally {
    app.debts.value = []
  }
})

it('uses one schedule for a debt linked to a credit-funded installment', () => {
  const plan: InstallmentPlan = {
    id: 33, title: 'plan', amount: 100, category: 'other', startDate: '1405/06/01',
    dueDay: 30, totalCount: 2, paidCount: 0, paymentMethod: 'credit',
  }
  app.installments.value = [plan]
  app.debts.value = [{
    id: 'loan', title: 'loan', type: 'loan', principalAmount: 200, remainingAmount: 200,
    minimumMonthlyPayment: 100, linkedInstallmentId: '33', priority: 'medium', isActive: true,
    createdAt: app.todayKey.value, updatedAt: app.todayKey.value,
  }]
  try {
    expect(app.totalDebtRemaining.value).toBe(200)
    app.recordDebtPayment(app.debts.value[0]!)
    expect(app.creditExpense.value).toBe(100)
    expect(app.activeDebts.value[0]?.remainingAmount).toBe(100)
    expect(app.totalDebtRemaining.value).toBe(200)
    expect(app.recordCreditPayment('1405/06', '100')).toBe(true)
    expect(app.totalDebtRemaining.value).toBe(100)
    app.removeInstallmentPlan(plan.id)
    expect(app.debts.value[0]?.remainingAmount).toBe(100)
    expect(app.totalDebtRemaining.value).toBe(100)
  } finally {
    app.debts.value = []
  }
})
