<script setup lang="ts">
const { amountsHidden, privateText } = usePrivacy()
const budgetyar = useBudgetyar()
const {
  debtForm,
  editingDebtId,
  selectedDebtStrategy,
  activeDebts,
  totalDebtRemaining,
  totalMinimumDebtPayments,
  totalExtraDebtPayments,
  selectedDebtPayoffPlan,
  recommendedDebtStrategy,
  debtFreedomDate,
  estimatedInterestSavings,
  debtPrincipalAmountInWords,
  debtRemainingAmountInWords,
  debtMinimumPaymentInWords,
  debtStartDatePickerValue,
  debtTargetPayoffDatePickerValue,
  formatMoneyInput,
  formatMoney,
  formatCompact,
  updateMoneyInput,
  addDebt,
  editDebt,
  deleteDebt,
  toggleDebt,
  recordDebtPayment,
  toPersianNumber,
  creditLimit,
  creditAdjustments,
  creditMonths,
  outstandingCreditMonths,
  unappliedCreditPayments,
  overdueCreditExpense,
  todayKey,
  creditExpense,
  creditRemaining,
  updateCreditLimit,
  recordCreditPayment,
  ignoreCreditMonth,
  restoreIgnoredCredit,
} = budgetyar
const settlementDialog = ref<HTMLDialogElement | null>(null)
const settlementMonth = ref('')
const settlementAmount = ref('')
const selectedCreditMonth = computed(() => outstandingCreditMonths.value.find((row) => row.month === settlementMonth.value))
const displayedCreditMonths = computed(() => [
  ...outstandingCreditMonths.value,
  ...creditMonths.value.filter((row) => !row.remaining).reverse(),
])
function openSettlement(month: string, amount: number) {
  if (amountsHidden.value) return
  settlementMonth.value = month
  settlementAmount.value = formatMoneyInput(amount)
  settlementDialog.value?.showModal()
}
function saveSettlement() {
  if (recordCreditPayment(settlementMonth.value, settlementAmount.value)) settlementDialog.value?.close()
}
const pageEditor = ref<{ open: () => void } | null>(null)
function startEditDebt(debt: Parameters<typeof editDebt>[0]) {
  editDebt(debt)
  pageEditor.value?.open()
}
</script>

<template>
  <section class="workspace-page debts-page">
    <div class="section-title">
      <div>
        <h2>بدهی‌ها</h2>
        <p>برنامه پرداخت حرفه‌ای با روش گلوله‌برفی یا بهمن</p>
      </div>
    </div>

    <div class="report-grid">
      <span><small>کل بدهی</small><strong>{{ formatMoney(totalDebtRemaining) }}</strong></span>
      <span><small>حداقل ماهانه</small><strong>{{ formatMoney(totalMinimumDebtPayments) }}</strong></span>
      <span><small>پرداخت اضافه</small><strong>{{ formatMoney(totalExtraDebtPayments) }}</strong></span>
      <span><small>‏تسویهٔ تقریبی پرونده‌های بدهی</small><strong>{{ debtFreedomDate }}</strong></span>
    </div>

    <section id="credit-settlement" class="workspace-disclosure" aria-labelledby="credit-settlement-title">
    <div class="credit-settings-inline">
      <label>سقف اعتبار
        <input :disabled="amountsHidden" :value="amountsHidden ? '••••' : formatMoneyInput(creditLimit)" type="text" inputmode="numeric" @input="updateCreditLimit" />
      </label>
      <span><small>بدهی اعتبار همه ماه‌ها</small><strong>{{ formatMoney(creditExpense) }}</strong></span>
      <span><small>اعتبار باقی‌مانده</small><strong>{{ formatMoney(creditRemaining) }}</strong></span>
    </div>

    <section class="credit-monthly-section">
      <div class="section-title compact">
        <div>
          <h3 id="credit-settlement-title">‏تسویهٔ اعتبار به تفکیک ماه</h3>
          <p>‏خرید در ماه خودش می‌ماند. ماندهٔ ماه‌های قبل تا تسویه از پول قابل‌خرج کم می‌شود.</p>
          <p v-if="overdueCreditExpense > 0">‏پرداخت‌نشده از ماه‌های قبل {{ formatMoney(overdueCreditExpense) }}</p>
        </div>
      </div>
      <div v-if="creditMonths.length" class="table-wrap">
        <table class="credit-monthly-table">
          <thead><tr><th>ماه خرید</th><th>مصرف اعتبار</th><th>تسویه‌شده</th><th>اصلاح دستی</th><th>مانده</th><th>عملیات</th></tr></thead>
          <tbody>
            <tr v-for="month in displayedCreditMonths" :key="month.month">
              <td data-label="ماه خرید"><bdi dir="ltr">{{ month.month }}</bdi><small v-if="month.remaining && month.month < todayKey.slice(0, 7)"> ‏مانده از ماه قبل</small></td>
              <td data-label="مصرف اعتبار">{{ formatMoney(month.purchases) }}</td>
              <td data-label="تسویه‌شده">{{ formatMoney(month.paid) }}</td>
              <td data-label="اصلاح دستی">{{ formatMoney(month.ignored) }}</td>
              <td data-label="مانده">{{ formatMoney(month.remaining) }}</td>
              <td data-label="عملیات">
                <div class="credit-month-actions">
                  <button v-if="month.remaining" class="secondary-button" type="button" :disabled="amountsHidden" @click="openSettlement(month.month, month.remaining)">‏ثبت تسویه</button>
                  <button v-if="month.remaining" class="soft-button" type="button" @click="ignoreCreditMonth(month.month)">نادیده گرفتن مانده</button>
                  <button v-if="creditAdjustments[month.month]" class="soft-button" type="button" @click="restoreIgnoredCredit(month.month)">بازگردانی اصلاح</button>
                  <span v-if="!month.remaining && !creditAdjustments[month.month]">تسویه‌شده</span>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-else class="empty-inline">هنوز خرید اعتباری ثبت نشده است.</p>
    </section>

    <p v-if="unappliedCreditPayments.length" role="status">
      ‏بخشی از تسویه‌های ثبت‌شده به خریدهای موجود تا تاریخ پرداخت وصل نیست و همچنان در خروج نقد حساب می‌شود.
      <NuxtLink to="/transactions">‏بررسی تراکنش‌ها</NuxtLink>
    </p>
    <dialog ref="settlementDialog" class="glass-panel credit-settlement-dialog" aria-labelledby="settlement-dialog-title">
      <form class="planning-form" @submit.prevent="saveSettlement">
        <h3 id="settlement-dialog-title">‏تسویهٔ اعتبار <bdi dir="ltr">{{ settlementMonth }}</bdi></h3>
        <p>‏ماندهٔ قابل پرداخت {{ formatMoney(selectedCreditMonth?.remaining ?? 0) }}</p>
        <p>‏تاریخ ثبت <bdi dir="ltr">{{ todayKey }}</bdi></p>
        <label>‏مبلغ پرداخت (تومان)
          <input v-model="settlementAmount" type="text" inputmode="numeric" :disabled="amountsHidden" required />
        </label>
        <button class="primary-button" type="submit" :disabled="!selectedCreditMonth || amountsHidden">‏ثبت تسویه</button>
        <button class="soft-button" type="button" @click="settlementDialog?.close()">‏انصراف</button>
      </form>
    </dialog>
    </section>

    <AppPageEditor ref="pageEditor" label="‏افزودن بدهی" :editing="!!editingDebtId" editing-label="‏ویرایش بدهی">
    <form class="installment-form planning-form" @submit.prevent="addDebt">
      <div v-if="editingDebtId" class="installment-edit-banner"><strong>ویرایش بدهی</strong></div>
      <label><span>عنوان بدهی</span><input v-model="debtForm.title" required /></label>
      <label>
        <span>نوع بدهی</span>
        <BudgetyarSelect v-model="debtForm.type">
          <option value="loan">وام</option>
          <option value="credit">اعتبار</option>
          <option value="personal">شخصی</option>
          <option value="installment">قسطی</option>
          <option value="other">سایر</option>
        </BudgetyarSelect>
      </label>
      <label>
        <span>مبلغ اولیه</span>
        <input :disabled="amountsHidden" :value="amountsHidden ? '••••' : formatMoneyInput(debtForm.principalAmount)" inputmode="numeric" @input="updateMoneyInput(debtForm, 'principalAmount', $event)" />
        <small v-if="debtPrincipalAmountInWords" class="amount-in-words">{{ privateText(debtPrincipalAmountInWords) }}</small>
      </label>
      <label>
        <span>مانده فعلی</span>
        <input :disabled="amountsHidden" :value="amountsHidden ? '••••' : formatMoneyInput(debtForm.remainingAmount)" inputmode="numeric" required @input="updateMoneyInput(debtForm, 'remainingAmount', $event)" />
        <small v-if="debtRemainingAmountInWords" class="amount-in-words">{{ privateText(debtRemainingAmountInWords) }}</small>
      </label>
      <label><span>سود سالانه</span><input v-model.number="debtForm.interestRateAnnual" type="number" min="0" step="0.1" /></label>
      <label>
        <span>حداقل پرداخت</span>
        <input :disabled="amountsHidden" :value="amountsHidden ? '••••' : formatMoneyInput(debtForm.minimumMonthlyPayment)" inputmode="numeric" @input="updateMoneyInput(debtForm, 'minimumMonthlyPayment', $event)" />
        <small v-if="debtMinimumPaymentInWords" class="amount-in-words">{{ privateText(debtMinimumPaymentInWords) }}</small>
      </label>
      <label><span>پرداخت اضافه</span><input :disabled="amountsHidden" :value="amountsHidden ? '••••' : formatMoneyInput(debtForm.extraMonthlyPayment)" inputmode="numeric" @input="updateMoneyInput(debtForm, 'extraMonthlyPayment', $event)" /></label>
      <label><span>روز سررسید</span><input v-model.number="debtForm.dueDay" type="number" min="1" max="31" /></label>
      <label><span>شروع</span><JalaliDatePicker v-model="debtStartDatePickerValue" class="date-picker-field" :clearable="false" popover-class="date-picker-popover" /></label>
      <label><span>هدف پایان</span><JalaliDatePicker v-model="debtTargetPayoffDatePickerValue" class="date-picker-field" placeholder="اختیاری" popover-class="date-picker-popover" /></label>
      <label><span>طلبکار</span><input v-model="debtForm.creditorName" /></label>
      <label>
        <span>اولویت</span>
        <BudgetyarSelect v-model="debtForm.priority"><option value="high">زیاد</option><option value="medium">متوسط</option><option value="low">کم</option></BudgetyarSelect>
      </label>
      <label class="check-row"><input v-model="debtForm.isActive" type="checkbox" /><span>فعال است</span></label>
      <label class="installment-description"><span>توضیح</span><textarea v-model="debtForm.note" rows="2" /></label>
      <button class="primary-button" type="submit">{{ editingDebtId ? 'ذخیره' : 'افزودن بدهی' }}</button>
    </form>
    </AppPageEditor>

    <section class="weekly-category-budget glass-panel planning-inline">
      <div class="weekly-category-head">
        <strong>استراتژی پرداخت</strong>
        <small v-if="recommendedDebtStrategy">پیشنهاد: {{ recommendedDebtStrategy === 'avalanche' ? 'بهمن' : 'گلوله‌برفی' }}</small>
      </div>
      <div class="segmented compact-toggle">
        <button type="button" :class="{ active: selectedDebtStrategy === 'snowball' }" @click="selectedDebtStrategy = 'snowball'">گلوله‌برفی</button>
        <button type="button" :class="{ active: selectedDebtStrategy === 'avalanche' }" @click="selectedDebtStrategy = 'avalanche'">بهمن</button>
      </div>
      <div class="cashflow-timeline">
        <span v-for="item in selectedDebtPayoffPlan.order" :key="item.debtId">
          <b>{{ toPersianNumber(item.order) }}. {{ item.title }}</b>
          <em v-if="item.monthsToPayoff !== null">{{ toPersianNumber(item.monthsToPayoff) }} ماه · سود {{ formatCompact(item.totalInterest) }}</em>
          <em v-else>‏تسویه در افق ۵۰ ساله پیش‌بینی نشد</em>
          <strong v-if="item.monthsToPayoff !== null">{{ formatCompact(item.totalPaid) }}</strong>
        </span>
      </div>
      <p v-if="estimatedInterestSavings !== null && selectedDebtPayoffPlan.order.length" class="empty-inline">صرفه‌جویی روش بهمن نسبت به گلوله‌برفی: {{ formatMoney(estimatedInterestSavings) }}</p>
    </section>

    <div v-if="activeDebts.length" class="installments-grid planning-card-grid">
      <article v-for="debt in activeDebts" :key="debt.id" class="installment-item">
        <div class="installment-item-head">
          <div><strong>{{ debt.title }}</strong><small>{{ debt.creditorName || 'بدون طلبکار' }} · روز {{ toPersianNumber(debt.dueDay || 0) }}</small></div>
          <span>{{ debt.interestRateAnnual || 0 }}٪</span>
        </div>
        <div class="installment-meta">
          <span>مانده: {{ formatMoney(debt.remainingAmount) }}</span>
          <span>حداقل: {{ formatMoney(debt.minimumMonthlyPayment) }}</span>
          <span>اضافه: {{ formatMoney(debt.extraMonthlyPayment || 0) }}</span>
        </div>
        <p v-if="debt.note">{{ debt.note }}</p>
        <div class="installment-actions">
          <button class="primary-button" type="button" @click="recordDebtPayment(debt)">پرداخت</button>
          <button class="soft-button" type="button" @click="startEditDebt(debt)">ویرایش</button>
          <button class="soft-button" type="button" @click="toggleDebt(debt.id)">غیرفعال</button>
          <button class="soft-button" type="button" @click="deleteDebt(debt.id)">حذف</button>
        </div>
      </article>
    </div>
    <EmptyState v-else compact title="هنوز بدهی ثبت نشده است." text="برای برنامه پرداخت، اولین بدهی را اضافه کن." />
  </section>
</template>

<style scoped>
#credit-settlement { scroll-margin-top: 1rem; }
.credit-settlement-dialog { width: min(28rem, calc(100% - 2rem)); padding: 1rem; color: var(--text); }
.credit-settlement-dialog::backdrop { background: #0009; }
</style>
