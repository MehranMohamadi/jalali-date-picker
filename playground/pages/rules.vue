<script setup lang="ts">
const { amountsHidden, privateText } = usePrivacy()
const budgetyar = useBudgetyar()
const {
  categorizationRuleForm,
  editingCategorizationRuleId,
  categorizationRules,
  activeCategorizationRules,
  suggestedCategorizationRules,
  acceptSuggestedCategorizationRule,
  categories,
  ruleMinAmountInWords,
  ruleMaxAmountInWords,
  formatMoneyInput,
  updateMoneyInput,
  addCategorizationRule,
  editCategorizationRule,
  deleteCategorizationRule,
  toggleCategorizationRule,
  applyCategorizationRulesToAllTransactions,
  getCategory,
} = budgetyar
const pageEditor = ref<{ open: () => void } | null>(null)
function startEditRule(rule: Parameters<typeof editCategorizationRule>[0]) {
  editCategorizationRule(rule)
  pageEditor.value?.open()
}

const defaultRuleCount = computed(() => categorizationRules.value.filter((rule) => rule.id.startsWith('preset-')).length)

function matchTypeLabel(value: string) {
  const labels: Record<string, string> = {
    contains: 'شامل متن',
    equals: 'برابر',
    startsWith: 'شروع با',
    endsWith: 'پایان با',
    regex: 'الگو',
    amountRange: 'بازه مبلغ',
    merchant: 'فروشنده',
  }
  return labels[value] ?? value
}

</script>

<template>
  <section class="workspace-page rules-page">
    <div class="section-title">
      <div>
        <h2>قوانین دسته‌بندی</h2>
        <p>دسته‌بندی خودکار تراکنش‌ها بر اساس متن، مبلغ یا فروشنده</p>
      </div>
      <button class="soft-button" type="button" @click="applyCategorizationRulesToAllTransactions">اعمال روی تراکنش‌های قبلی</button>
    </div>

    <div class="report-grid">
      <span><small>کل قوانین</small><strong>{{ categorizationRules.length }}</strong></span>
      <span><small>فعال</small><strong>{{ activeCategorizationRules.length }}</strong></span>
      <span><small>پیش‌فرض</small><strong>{{ defaultRuleCount }}</strong></span>
      <span><small>اولویت بعدی</small><strong>{{ categorizationRuleForm.priority }}</strong></span>
    </div>

    <section v-if="suggestedCategorizationRules.length" class="glass-panel notification-panel">
      <h3>‏پیشنهاد از اصلاح‌های قبلی</h3>
      <article v-for="entry in suggestedCategorizationRules" :key="entry.title" class="notification-suggestion">
        <div><strong>{{ entry.title }} ← {{ getCategory(entry.categoryId).label }}</strong>
          <small>‏{{ entry.count.toLocaleString('fa-IR') }} بار اصلاح به این دسته</small></div>
        <button type="button" class="soft-button" @click="acceptSuggestedCategorizationRule(entry)">‏ساخت قانون</button>
      </article>
    </section>

    <AppPageEditor ref="pageEditor" label="‏افزودن قانون" :editing="!!editingCategorizationRuleId" editing-label="‏ویرایش قانون">
    <form class="installment-form planning-form" @submit.prevent="addCategorizationRule">
      <div v-if="editingCategorizationRuleId" class="installment-edit-banner"><strong>ویرایش قانون</strong></div>
      <label><span>عنوان قانون</span><input v-model="categorizationRuleForm.title" required /></label>
      <label>
        <span>نوع تطبیق</span>
        <BudgetyarSelect v-model="categorizationRuleForm.matchType">
          <option value="contains">شامل متن</option>
          <option value="equals">برابر</option>
          <option value="startsWith">شروع با</option>
          <option value="endsWith">پایان با</option>
          <option value="regex">Regex</option>
          <option value="amountRange">بازه مبلغ</option>
          <option value="merchant">فروشنده</option>
        </BudgetyarSelect>
      </label>
      <label><span>متن / الگو</span><input v-model="categorizationRuleForm.pattern" /></label>
      <label><span>فروشنده</span><input v-model="categorizationRuleForm.merchantName" /></label>
      <label>
        <span>حداقل مبلغ</span>
        <input :disabled="amountsHidden" :value="amountsHidden ? '••••' : formatMoneyInput(categorizationRuleForm.minAmount)" inputmode="numeric" @input="updateMoneyInput(categorizationRuleForm, 'minAmount', $event)" />
        <small v-if="ruleMinAmountInWords" class="amount-in-words">{{ privateText(ruleMinAmountInWords) }}</small>
      </label>
      <label>
        <span>حداکثر مبلغ</span>
        <input :disabled="amountsHidden" :value="amountsHidden ? '••••' : formatMoneyInput(categorizationRuleForm.maxAmount)" inputmode="numeric" @input="updateMoneyInput(categorizationRuleForm, 'maxAmount', $event)" />
        <small v-if="ruleMaxAmountInWords" class="amount-in-words">{{ privateText(ruleMaxAmountInWords) }}</small>
      </label>
      <label>
        <span>دسته مقصد</span>
        <BudgetyarSelect v-model="categorizationRuleForm.categoryId">
          <option v-for="category in categories" :key="category.key" :value="category.key">{{ category.icon }} {{ category.label }}</option>
        </BudgetyarSelect>
      </label>
      <label>
        <span>نوع تراکنش</span>
        <BudgetyarSelect v-model="categorizationRuleForm.transactionType">
          <option value="">همه</option>
          <option value="expense">هزینه</option>
          <option value="income">درآمد</option>
        </BudgetyarSelect>
      </label>
      <label>
        <span>روش پرداخت</span>
        <BudgetyarSelect v-model="categorizationRuleForm.paymentMethod">
          <option value="">همه</option>
          <option value="cash">نقدی</option>
          <option value="credit">اعتباری</option>
        </BudgetyarSelect>
      </label>
      <label><span>اولویت</span><input v-model.number="categorizationRuleForm.priority" type="number" min="1" /></label>
      <label class="check-row"><input v-model="categorizationRuleForm.isActive" type="checkbox" /><span>فعال</span></label>
      <label class="check-row"><input v-model="categorizationRuleForm.applyToExisting" type="checkbox" /><span>بعد از ذخیره روی قبلی‌ها اعمال شود</span></label>
      <button class="primary-button" type="submit">{{ editingCategorizationRuleId ? 'ذخیره' : 'افزودن قانون' }}</button>
    </form>
    </AppPageEditor>

    <div v-if="categorizationRules.length" class="installments-grid planning-card-grid">
      <article v-for="rule in categorizationRules" :key="rule.id" class="installment-item">
        <div class="installment-item-head">
          <div><strong>{{ rule.title }}</strong><small>{{ matchTypeLabel(rule.matchType) }} · {{ rule.pattern || rule.merchantName || 'بازه مبلغ' }}</small></div>
          <span>{{ rule.isActive ? 'فعال' : 'خاموش' }}</span>
        </div>
        <div class="installment-meta">
          <span>دسته: {{ getCategory(rule.categoryId).label }}</span>
          <span>اولویت: {{ rule.priority }}</span>
        </div>
        <div class="installment-actions">
          <button class="soft-button" type="button" @click="toggleCategorizationRule(rule.id)">{{ rule.isActive ? 'خاموش' : 'فعال' }}</button>
          <button class="soft-button" type="button" @click="startEditRule(rule)">ویرایش</button>
          <button class="soft-button" type="button" @click="deleteCategorizationRule(rule.id)">حذف</button>
        </div>
      </article>
    </div>
    <EmptyState v-else compact title="هنوز قانونی نداری." text="برای دسته‌بندی خودکار یک قانون ساده بساز." />
  </section>
</template>
