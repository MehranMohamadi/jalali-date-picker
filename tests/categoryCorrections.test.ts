import { describe, expect, it, vi } from 'vitest'
import { useBudgetyar } from '../playground/composables/useBudgetyar'

describe('suggestions from deliberate category corrections', () => {
  it('requires three consistent corrections and creates a rule only on acceptance', async () => {
    vi.stubGlobal('window', { setTimeout: vi.fn() })
    try {
      const app = useBudgetyar()
      app.transactions.value = [1, 2, 3].map((id) => ({
        id, type: 'expense', title: 'بازارچهٔ نمونه', category: 'other', amount: 1500, date: app.todayKey.value,
      }))
      expect(app.suggestCategorizationRules()).toEqual([])
      for (const id of [1, 2, 3]) {
        app.editTransaction(app.transactions.value.find((item) => item.id === id)!)
        app.form.category = 'food'
        app.saveTransaction()
      }
      const [suggestion] = app.suggestCategorizationRules()
      expect(suggestion).toMatchObject({ title: 'بازارچهٔ نمونه', categoryId: 'food', count: 3 })
      expect(app.categorizationRules.value.some((rule) => rule.pattern === suggestion!.title)).toBe(false)
      app.acceptSuggestedCategorizationRule(suggestion!)
      expect(app.categorizationRules.value.find((rule) => rule.pattern === suggestion!.title))
        .toMatchObject({ categoryId: 'food', transactionType: 'expense', applyToExisting: false })
      expect(app.suggestCategorizationRules()).toEqual([])
    } finally {
      await new Promise<void>((resolve) => setImmediate(resolve))
      vi.unstubAllGlobals()
    }
  })
})
