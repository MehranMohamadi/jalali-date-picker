import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue'
import { privateFormatter, usePrivacy } from './usePrivacy'

import {
  Chart,
  type ChartData,
  type ChartOptions,
  type TooltipItem,
  registerables,
} from 'chart.js'
import { Capacitor, registerPlugin } from '@capacitor/core'
import { requestCloudApi } from './cloudApi'
import { useConfirm } from './useConfirm'
import { restoreSubscriptions, type Subscription } from '../../src/utils/subscriptions'
import { addJalaliDays, getJalaliMonthLength, parseJalaliInput, toGregorian, toJalali } from '../../src/utils/jalali'
import { statementEntryKey, type StatementEntry } from '../../src/utils/statementCsv'
import { draftSharedReceipt } from '../../src/utils/sharedReceipt'
import { getBankSuggestionAmount } from '../../src/utils/bankNotification'
import { applyCreditAdjustments, getCreditLedger } from '../../src/utils/creditLedger'
import { localAccountKey, planLocalAccountSwitch } from '../../src/utils/accountLocal'
import { BackupImportError, MAX_BACKUP_BYTES, backupRecoveryKey, parseBackupFile } from '../../src/utils/backupImport'
import { DEVICE_JOURNAL_KEY, DEVICE_SCHEMA_KEY, deviceFields, readDeviceRecord, recoverDeviceWrite, writeDeviceBatch } from '../../src/utils/deviceStorage'
import { getForecastInstallmentEvents, getNextUnpaidInstallmentIndex, getPaidInstallmentIndexes, setInstallmentPaid } from '../../src/utils/installmentLedger'
import {
  buildCashflowTimeline,
  getCashflowRiskLevel,
  getPurchaseDecision,
  getRecurringNextDueDate as getPlanningRecurringNextDueDate,
  nextRecurringOccurrence,
  type CashflowForecastDay,
  type CashflowRiskLevel,
  type PurchaseDecisionResult,
  type RecurringFrequency,
} from '../../src/utils/budgetyarPlanning'
import {
  calculateDebtPayoffPlan as calculateAdvancedDebtPayoffPlan,
  calculateFinancialHealthScore,
  calculateIrregularIncomeBudget,
  matchCategorizationRule,
  type CategorizationMatchType,
  type DebtPayoffPlan,
  type DebtPayoffStrategy,
  type FinancialHealthLevel,
  type IncomeBudgetingMode,
} from '../../src/utils/budgetyarAdvancedFinance'
import {
  calculateGoalScenario,
  calculateGoalSnapshot,
  formatGoalHealthLabel,
  formatGoalModeLabel,
  type GoalCommitmentMode,
  type GoalMarketRates,
  type GoalTargetValuePolicy,
  type GoalTrackingMode,
} from '../../src/utils/budgetyarGoals'
import {
  getTransactionCategories,
  getTransactionSubCategories,
  matchesTransactionCategory,
  resolveTransactionCategories,
} from '../../src/utils/transactionCategories'

Chart.register(...registerables)
const BankNotifications = registerPlugin<BankNotificationsPlugin>('BankNotifications')

export type TransactionType = 'income' | 'expense'

const confirmDialog = useConfirm()
export type PaymentMethod = 'cash' | 'credit'
export type CashFlowMode = 'regular' | 'afterCredit' | 'afterCommitments'
export type ThemeMode = 'dark' | 'light' | 'forest'
export type StorageMode = 'local' | 'cloud'
export type GoalPriority = 'low' | 'medium' | 'high'
export type GoalUnit = 'irr' | 'goldGram' | 'silverGram' | 'usd'
export type GoalStatus = 'active' | 'paused' | 'completed' | 'archived'
export type RecurringItemType = 'income' | 'expense'
export type CashflowForecastPeriod = 'untilEndOfMonth' | 'next30Days' | 'next90Days'
export type BudgetyarDebtType = 'loan' | 'credit' | 'personal' | 'installment' | 'other'

export type CategoryKey = string
export type ExportFormat = 'PDF' | 'Excel' | 'CSV' | 'JSON'

export interface Category {
  key: CategoryKey
  label: string
  icon: string
  color: string
}

export interface Tag {
  key: string
  label: string
  icon: string
  color: string
}

export interface Transaction {
  id: number
  type: TransactionType
  title: string
  amount: number
  date: string
  category?: CategoryKey
  categories?: CategoryKey[]
  tags?: string[]
  description?: string
  paymentMethod?: PaymentMethod
  isEssential?: boolean
  isLoan?: boolean
  loanPerson?: string
  sourceType?: 'manual' | 'recurring' | 'installment' | 'bank-notification' | 'credit-payment'
  sourceId?: string
  sourceDate?: string
  installmentIndex?: number
  bankNotificationId?: string
  autoCategorized?: boolean
  categorizationRuleId?: string
  merchantName?: string
  categoryCorrection?: boolean
}

export interface BudgetGoal {
  category: CategoryKey
  budget: number
}

export interface InstallmentPlan {
  id: number
  title: string
  amount: number
  category: CategoryKey
  startDate: string
  dueDay: number
  totalCount: number
  paidCount: number
  paidIndexes?: number[]
  description?: string
  paymentMethod: PaymentMethod
}

export interface BudgetyarGoal {
  id: string
  title: string
  targetAmount: number
  savedAmount: number
  unit?: GoalUnit
  trackingMode?: GoalTrackingMode
  baseCurrency?: 'irr' | 'usd'
  targetQuantity?: number
  assetCode?: string
  targetValuePolicy?: GoalTargetValuePolicy
  inflationRate?: number
  priceSource?: string
  contributionFrequency?: 'none' | 'weekly' | 'monthly' | 'salary-day' | 'custom'
  plannedContribution?: number
  reminderPolicy?: 'none' | 'before-due' | 'every-week' | 'manual'
  commitmentMode?: GoalCommitmentMode
  coolingOffPeriod?: number
  targetDate?: string
  categoryId?: string
  priority: GoalPriority
  icon?: string
  color?: string
  note?: string
  status?: GoalStatus
  isArchived: boolean
  createdAt: string
  updatedAt: string
}

export interface BudgetyarGoalTransaction {
  id: string
  goalId: string
  type: 'DEPOSIT' | 'WITHDRAWAL' | 'TRANSFER_IN' | 'TRANSFER_OUT' | 'ADJUSTMENT' | 'ASSET_PURCHASE' | 'ASSET_SALE'
  baseAmount: number
  quantity: number
  unitPrice: number
  fee: number
  currency: 'irr' | 'usd'
  assetCode?: string
  occurredAt: string
  note?: string
  sourceAccountId?: string
  relatedTransactionId?: string
  idempotencyKey: string
  createdAt: string
}

export interface BudgetyarRecurringItem {
  id: string
  title: string
  type: RecurringItemType
  amount: number
  categoryId?: string
  frequency: RecurringFrequency
  startDate: string
  endDate?: string
  dueDay?: number
  paymentMethod?: PaymentMethod
  isSubscription: boolean
  isActive: boolean
  reminderDaysBefore: number
  lastAppliedDate?: string
  skippedDates?: string[]
  note?: string
  createdAt: string
  updatedAt: string
}

export interface BudgetyarDebt {
  id: string
  title: string
  type: BudgetyarDebtType
  principalAmount: number
  remainingAmount: number
  interestRateAnnual?: number
  minimumMonthlyPayment: number
  extraMonthlyPayment?: number
  dueDay?: number
  startDate?: string
  targetPayoffDate?: string
  linkedInstallmentId?: string
  creditorName?: string
  priority: GoalPriority
  isActive: boolean
  note?: string
  createdAt: string
  updatedAt: string
}

export interface BudgetyarCategorizationRule {
  id: string
  title: string
  isActive: boolean
  matchType: CategorizationMatchType
  pattern?: string
  minAmount?: number
  maxAmount?: number
  merchantName?: string
  categoryId: string
  transactionType?: TransactionType
  paymentMethod?: PaymentMethod
  priority: number
  applyToExisting: boolean
  createdAt: string
  updatedAt: string
}

export interface BudgetyarIncomeSettings {
  mode: IncomeBudgetingMode
  fixedMonthlyIncome?: number
  manualBudgetBase?: number
  historyMonths: 3 | 6 | 12
  safetyBufferPercent: number
  badMonthReservePercent: number
  essentialPercent: number
  savingPercent: number
  flexiblePercent: number
  updatedAt: string
}

interface BankAppOption {
  packageName: string
  label: string
}

interface BankNotificationStatus {
  isAndroid: boolean
  isEnabled: boolean
  selectedPackage: string
  selectedAppLabel: string
}

interface BankNotificationSuggestion {
  id: string
  sourcePackage: string
  sourceApp: string
  title: string
  amount: number
  category: CategoryKey
  postTime: number
  rawText: string
}

interface BankNotificationsPlugin {
  getStatus: () => Promise<BankNotificationStatus>
  openNotificationSettings: () => Promise<void>
  getSelectableApps: () => Promise<{ apps: BankAppOption[] }>
  setSelectedPackage: (options: { packageName: string }) => Promise<void>
  getSuggestions: () => Promise<{ suggestions: BankNotificationSuggestion[] }>
  markSuggestion: (options: { id: string; action: 'accepted' | 'dismissed' }) => Promise<void>
}

interface ToastMessage {
  id: number
  text: string
}

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

interface FileShareNavigator extends Navigator {
  canShare?: (data: { files?: File[] }) => boolean
  share?: (data: { files?: File[]; title?: string; text?: string }) => Promise<void>
}

const defaultCategories: Category[] = [
  { key: 'food', label: 'غذا', icon: '🍔', color: '#22d3ee' },
  { key: 'transport', label: 'حمل و نقل', icon: '🚗', color: '#60a5fa' },
  { key: 'rent', label: 'اجاره', icon: '🏠', color: '#a78bfa' },
  { key: 'shopping', label: 'خرید', icon: '🛒', color: '#f472b6' },
  { key: 'bills', label: 'قبوض', icon: '💡', color: '#facc15' },
  { key: 'fun', label: 'سرگرمی', icon: '🎮', color: '#34d399' },
  { key: 'sport', label: 'ورزش', icon: '🏋️', color: '#fb7185' },
  { key: 'clothes', label: 'پوشاک', icon: '👕', color: '#38bdf8' },
  { key: 'health', label: 'درمان', icon: '💊', color: '#4ade80' },
  { key: 'education', label: 'آموزش', icon: '📚', color: '#818cf8' },
  { key: 'travel', label: 'سفر', icon: '✈️', color: '#2dd4bf' },
  { key: 'pets', label: 'حیوانات', icon: '🐶', color: '#fb923c' },
  { key: 'gift', label: 'هدیه', icon: '🎁', color: '#c084fc' },
  { key: 'other', label: 'سایر', icon: '📦', color: '#94a3b8' },
]

const persianOnes = ['', 'یک', 'دو', 'سه', 'چهار', 'پنج', 'شش', 'هفت', 'هشت', 'نه']
const persianTeens = ['ده', 'یازده', 'دوازده', 'سیزده', 'چهارده', 'پانزده', 'شانزده', 'هفده', 'هجده', 'نوزده']
const persianTens = ['', '', 'بیست', 'سی', 'چهل', 'پنجاه', 'شصت', 'هفتاد', 'هشتاد', 'نود']
const persianHundreds = ['', 'صد', 'دویست', 'سیصد', 'چهارصد', 'پانصد', 'ششصد', 'هفتصد', 'هشتصد', 'نهصد']
const persianScales = ['', 'هزار', 'میلیون', 'میلیارد', 'تریلیون', 'کوادریلیون']

const categories = ref<Category[]>([...defaultCategories])
const tags = ref<Tag[]>([])

const transactions = ref<Transaction[]>([

])

const budgets = ref<BudgetGoal[]>(defaultCategories.map(({ key }) => ({ category: key, budget: 0 })))

const activeSection = ref('داشبورد')
const isMobileMenuOpen = ref(false)
const isMobileViewport = ref(false)
const THEME_STORAGE_KEY = 'budgetyar-theme-v1'
const CLOUD_SETTINGS_STORAGE_KEY = 'budgetyar-cloud-settings-v1'
const navItems = ['داشبورد', 'درآمدها', 'هزینه‌ها', 'بودجه‌ها', 'قسط‌ها', 'گزارش‌ها', 'آمار', 'اعلان‌ها', 'تنظیمات']
const months = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند']
const currentJalaliDate = reactive(getCurrentJalaliDate())
const todayKey = computed(() => formatJalaliInputDate(currentJalaliDate))
const currentMonthPrefix = computed(() => getJalaliMonthPrefix(currentJalaliDate))
const currentMonthLength = computed(() => getJalaliMonthLength(currentJalaliDate.year, currentJalaliDate.month))
const currentMonthStartKey = computed(() => formatJalaliInputDate({ ...currentJalaliDate, day: 1 }))
const currentMonthEndKey = computed(() => formatJalaliInputDate({ ...currentJalaliDate, day: currentMonthLength.value }))
const currentWeekRange = computed(() => getCurrentWeekRange(currentJalaliDate))
const currentWeekStartKey = computed(() => formatJalaliInputDate(currentWeekRange.value.start))
const currentWeekEndKey = computed(() => formatJalaliInputDate(currentWeekRange.value.end))
const currentMonthYear = computed(() => `${months[currentJalaliDate.month - 1]} ${toPersianNumber(currentJalaliDate.year)}`)
const years = computed(() => [currentJalaliDate.year - 1, currentJalaliDate.year, currentJalaliDate.year + 1].map(toPersianNumber))
const defaultCategorizationRuleTemplates = [
  { id: 'snap', title: 'اسنپ', pattern: 'اسنپ', preferredCategory: 'حمل و نقل', fallbackCategory: 'transport' },
  { id: 'tapsi', title: 'تپسی', pattern: 'تپسی', preferredCategory: 'حمل و نقل', fallbackCategory: 'transport' },
  { id: 'fuel', title: 'بنزین و سوخت', pattern: 'پمپ بنزین', preferredCategory: 'سوخت و بنزین', fallbackCategory: 'transport' },
  { id: 'parking', title: 'پارکینگ', pattern: 'پارکینگ', preferredCategory: 'پارکینگ و عوارض', fallbackCategory: 'transport' },
  { id: 'car-repair', title: 'تعمیر خودرو', pattern: 'تعمیرگاه', preferredCategory: 'تعمیر و نگهداری خودرو', fallbackCategory: 'transport' },
  { id: 'digikala', title: 'دیجی‌کالا', pattern: 'دیجی‌کالا', preferredCategory: 'خرید', fallbackCategory: 'shopping' },
  { id: 'snapfood', title: 'اسنپ‌فود', pattern: 'اسنپ‌فود', preferredCategory: 'رستوران و غذای بیرون', fallbackCategory: 'food' },
  { id: 'restaurant', title: 'رستوران', pattern: 'رستوران', preferredCategory: 'رستوران و غذای بیرون', fallbackCategory: 'food' },
  { id: 'cafe', title: 'کافه', pattern: 'کافه', preferredCategory: 'کافه و قهوه', fallbackCategory: 'food' },
  { id: 'coffee', title: 'قهوه', pattern: 'قهوه', preferredCategory: 'کافه و قهوه', fallbackCategory: 'food' },
  { id: 'tea', title: 'چای', pattern: 'چای', preferredCategory: 'خواربار و سوپرمارکت', fallbackCategory: 'food' },
  { id: 'water', title: 'آب معدنی', pattern: 'آب', preferredCategory: 'خواربار و سوپرمارکت', fallbackCategory: 'food' },
  { id: 'soda', title: 'نوشابه', pattern: 'نوشابه', preferredCategory: 'خواربار و سوپرمارکت', fallbackCategory: 'food' },
  { id: 'juice', title: 'آبمیوه و نوشیدنی', pattern: 'آبمیوه', preferredCategory: 'خواربار و سوپرمارکت', fallbackCategory: 'food' },
  { id: 'milk', title: 'شیر و لبنیات', pattern: 'شیر', preferredCategory: 'خواربار و سوپرمارکت', fallbackCategory: 'food' },
  { id: 'bread', title: 'نان', pattern: 'نان', preferredCategory: 'خواربار و سوپرمارکت', fallbackCategory: 'food' },
  { id: 'rice', title: 'برنج و حبوبات', pattern: 'برنج', preferredCategory: 'خواربار و سوپرمارکت', fallbackCategory: 'food' },
  { id: 'meat', title: 'گوشت و مرغ', pattern: 'گوشت', preferredCategory: 'خواربار و سوپرمارکت', fallbackCategory: 'food' },
  { id: 'fruit', title: 'میوه و سبزی', pattern: 'میوه', preferredCategory: 'خواربار و سوپرمارکت', fallbackCategory: 'food' },
  { id: 'fastfood', title: 'فست‌فود', pattern: 'فست', preferredCategory: 'رستوران و غذای بیرون', fallbackCategory: 'food' },
  { id: 'pizza', title: 'پیتزا', pattern: 'پیتزا', preferredCategory: 'رستوران و غذای بیرون', fallbackCategory: 'food' },
  { id: 'kebab', title: 'کباب', pattern: 'کباب', preferredCategory: 'رستوران و غذای بیرون', fallbackCategory: 'food' },
  { id: 'sandwich', title: 'ساندویچ', pattern: 'ساندویچ', preferredCategory: 'رستوران و غذای بیرون', fallbackCategory: 'food' },
  { id: 'sweet', title: 'شیرینی و کیک', pattern: 'شیرینی', preferredCategory: 'رستوران و غذای بیرون', fallbackCategory: 'food' },
  { id: 'supermarket', title: 'سوپرمارکت', pattern: 'سوپر', preferredCategory: 'خواربار و سوپرمارکت', fallbackCategory: 'food' },
  { id: 'internet', title: 'اینترنت', pattern: 'اینترنت', preferredCategory: 'اینترنت و تلفن', fallbackCategory: 'bills' },
  { id: 'wifi', title: 'وای‌فای و مودم', pattern: 'وای‌فای', preferredCategory: 'اینترنت و تلفن', fallbackCategory: 'bills' },
  { id: 'modem', title: 'مودم', pattern: 'مودم', preferredCategory: 'تکنولوژی', fallbackCategory: 'other' },
  { id: 'charge', title: 'شارژ سیم‌کارت', pattern: 'شارژ', preferredCategory: 'اینترنت و تلفن', fallbackCategory: 'bills' },
  { id: 'mci', title: 'همراه اول', pattern: 'همراه اول', preferredCategory: 'اینترنت و تلفن', fallbackCategory: 'bills' },
  { id: 'irancell', title: 'ایرانسل', pattern: 'ایرانسل', preferredCategory: 'اینترنت و تلفن', fallbackCategory: 'bills' },
  { id: 'rightel', title: 'رایتل', pattern: 'رایتل', preferredCategory: 'اینترنت و تلفن', fallbackCategory: 'bills' },
  { id: 'utilities', title: 'قبض خدماتی', pattern: 'قبض', preferredCategory: 'آب، برق و گاز', fallbackCategory: 'bills' },
  { id: 'electricity', title: 'برق', pattern: 'برق', preferredCategory: 'آب، برق و گاز', fallbackCategory: 'bills' },
  { id: 'gas', title: 'گاز', pattern: 'گاز', preferredCategory: 'آب، برق و گاز', fallbackCategory: 'bills' },
  { id: 'water-bill', title: 'آب و فاضلاب', pattern: 'فاضلاب', preferredCategory: 'آب، برق و گاز', fallbackCategory: 'bills' },
  { id: 'rent', title: 'اجاره خانه', pattern: 'اجاره', preferredCategory: 'اجاره', fallbackCategory: 'rent' },
  { id: 'home-repair', title: 'تعمیرات خانه', pattern: 'تعمیرات', preferredCategory: 'خانه و تعمیرات', fallbackCategory: 'rent' },
  { id: 'pharmacy', title: 'داروخانه', pattern: 'داروخانه', preferredCategory: 'دارو و دندان‌پزشکی', fallbackCategory: 'health' },
  { id: 'doctor', title: 'پزشک', pattern: 'پزشک', preferredCategory: 'درمان', fallbackCategory: 'health' },
  { id: 'tuition', title: 'شهریه', pattern: 'شهریه', preferredCategory: 'آموزش', fallbackCategory: 'education' },
  { id: 'book', title: 'کتاب', pattern: 'کتاب', preferredCategory: 'کتاب و آموزش آنلاین', fallbackCategory: 'education' },
  { id: 'clothes', title: 'پوشاک', pattern: 'پوشاک', preferredCategory: 'پوشاک', fallbackCategory: 'clothes' },
  { id: 'gym', title: 'باشگاه', pattern: 'باشگاه', preferredCategory: 'ورزش', fallbackCategory: 'sport' },
  { id: 'cinema', title: 'سینما', pattern: 'سینما', preferredCategory: 'تفریح و سرگرمی دیجیتال', fallbackCategory: 'fun' },
  { id: 'petshop', title: 'پت‌شاپ', pattern: 'پت‌شاپ', preferredCategory: 'حیوانات', fallbackCategory: 'pets' },
  { id: 'insurance', title: 'بیمه', pattern: 'بیمه', preferredCategory: 'بیمه', fallbackCategory: 'other' },
  { id: 'bank-fee', title: 'کارمزد بانکی', pattern: 'کارمزد', preferredCategory: 'کارمزد بانکی', fallbackCategory: 'other' },
  { id: 'gift', title: 'هدیه', pattern: 'هدیه', preferredCategory: 'هدیه', fallbackCategory: 'gift' },
  { id: 'subscription', title: 'اشتراک', pattern: 'اشتراک', preferredCategory: 'اشتراک‌ها', fallbackCategory: 'other' },
  { id: 'tax', title: 'مالیات', pattern: 'مالیات', preferredCategory: 'مالیات و عوارض', fallbackCategory: 'other' },
] as const
const defaultIncomeSettings: BudgetyarIncomeSettings = {
  mode: 'average',
  historyMonths: 3,
  safetyBufferPercent: 15,
  badMonthReservePercent: 10,
  essentialPercent: 60,
  savingPercent: 20,
  flexiblePercent: 20,
  updatedAt: todayKey.value,
}
const query = ref('')
const selectedMonth = ref(months[currentJalaliDate.month - 1])
const selectedYear = ref(toPersianNumber(currentJalaliDate.year))
const selectedCategory = ref('همه')
const selectedType = ref('همه')
const dateRange = reactive({ start: '', end: '' })
const pickerDateRange = computed({
  get: () => ({
    start: jalaliInputToIso(dateRange.start),
    end: jalaliInputToIso(dateRange.end),
  }),
  set: (value: { start: string | null; end: string | null }) => {
    dateRange.start = value.start ? isoToJalaliInput(value.start) : ''
    dateRange.end = value.end ? isoToJalaliInput(value.end) : ''
  },
})
const isModalOpen = ref(false)
const formType = ref<TransactionType>('expense')
const toasts = ref<ToastMessage[]>([])
const cloudAuthStatus = ref<'unknown' | 'checking' | 'authenticated' | 'unauthenticated' | 'unavailable'>('unknown')
const cloudAuthMessage = ref('')
const cloudSnapshotVersion = ref(0)
const cloudSyncStatus = ref<'idle' | 'working' | 'success' | 'error'>('idle')
const cloudSyncMessage = ref('')
const storageMode = ref<StorageMode>('local')
const cloudDirty = ref(false)
const cloudConflict = ref(false)
let cloudReadyForAutoSync = false
let cloudAutoSyncTimer: ReturnType<typeof setTimeout> | null = null
let cloudLastSnapshotJson = ''
let cloudAccountId = ''
const editingId = ref<number | null>(null)
const expenseShareCanvas = ref<HTMLCanvasElement | null>(null)
const categoryBarCanvas = ref<HTMLCanvasElement | null>(null)
const trendLineCanvas = ref<HTMLCanvasElement | null>(null)
const statsExpenseMixCanvas = ref<HTMLCanvasElement | null>(null)
const statsBudgetUsageCanvas = ref<HTMLCanvasElement | null>(null)
const statsDailyExpenseCanvas = ref<HTMLCanvasElement | null>(null)
const statsWeeklyFlowCanvas = ref<HTMLCanvasElement | null>(null)
const statsCashFlowCanvas = ref<HTMLCanvasElement | null>(null)
const statsEssentialCanvas = ref<HTMLCanvasElement | null>(null)
const statsPaymentMethodCanvas = ref<HTMLCanvasElement | null>(null)
const statsMonthlyTrendCanvas = ref<HTMLCanvasElement | null>(null)
const statsCommitmentCanvas = ref<HTMLCanvasElement | null>(null)
const expenseShareChart = shallowRef<Chart<'doughnut'> | null>(null)
const categoryBarChart = shallowRef<Chart<'bar'> | null>(null)
const trendLineChart = shallowRef<Chart<'line'> | null>(null)
const statsExpenseMixChart = shallowRef<Chart<'polarArea'> | null>(null)
const statsBudgetUsageChart = shallowRef<Chart<'bar'> | null>(null)
const statsDailyExpenseChart = shallowRef<Chart<'line'> | null>(null)
const statsWeeklyFlowChart = shallowRef<Chart<'bar'> | null>(null)
const statsCashFlowChart = shallowRef<Chart<'bar'> | null>(null)
const statsEssentialChart = shallowRef<Chart<'doughnut'> | null>(null)
const statsPaymentMethodChart = shallowRef<Chart<'bar'> | null>(null)
const statsMonthlyTrendChart = shallowRef<Chart<'line'> | null>(null)
const statsCommitmentChart = shallowRef<Chart<'doughnut'> | null>(null)
let chartSyncFrame: number | null = null
let mobileViewportQuery: MediaQueryList | null = null
let mobileViewportListener: ((event: MediaQueryListEvent) => void) | null = null

const form = reactive({
  amount: 0,
  title: '',
  date: todayKey.value,
  category: 'food' as CategoryKey,
  subCategories: [] as string[],
  description: '',
  paymentMethod: 'cash' as PaymentMethod,
  isEssential: true,
  isLoan: false,
  loanPerson: '',
})

function toggleSubCategory(key: CategoryKey) {
  if (!tags.value.some((tag) => tag.key === key)) return
  const index = form.subCategories.indexOf(key)
  if (index > -1) {
    form.subCategories.splice(index, 1)
  } else {
    form.subCategories.push(key)
  }
}
const formAmountInWords = computed(() => formatMoneyWords(form.amount))
const formDatePickerValue = computed({
  get: () => jalaliInputToIso(form.date),
  set: (value: string | null) => {
    form.date = value ? isoToJalaliInput(value) : ''
  },
})

const categoryForm = reactive({
  label: '',
  icon: '✨',
  budget: 1000000,
})
const installments = ref<InstallmentPlan[]>([])
const goals = ref<BudgetyarGoal[]>([])
const subscriptions = ref<Subscription[]>([])
const goalTransactions = ref<BudgetyarGoalTransaction[]>([])
const marketRates = ref<GoalMarketRates | null>(null)
const marketRatesLoading = ref(false)
const marketRatesError = ref('')
const recurringItems = ref<BudgetyarRecurringItem[]>([])
const debts = ref<BudgetyarDebt[]>([])
const categorizationRules = ref<BudgetyarCategorizationRule[]>([])
const incomeSettings = ref<BudgetyarIncomeSettings>({ ...defaultIncomeSettings })
const editingInstallmentId = ref<number | null>(null)
const editingGoalId = ref<string | null>(null)
const editingRecurringItemId = ref<string | null>(null)
const editingDebtId = ref<string | null>(null)
const editingCategorizationRuleId = ref<string | null>(null)
const cashflowForecastPeriod = ref<CashflowForecastPeriod>('untilEndOfMonth')
const selectedDebtStrategy = ref<DebtPayoffStrategy>('snowball')
const installmentForm = reactive({
  title: '',
  amount: 0,
  category: 'other' as CategoryKey,
  startDate: todayKey.value,
  dueDay: currentJalaliDate.day,
  totalCount: 12,
  description: '',
  paymentMethod: 'cash' as PaymentMethod,
})
const goalForm = reactive({
  title: '',
  targetAmount: 0,
  savedAmount: 0,
  unit: 'irr' as GoalUnit,
  trackingMode: 'FIXED_MONEY' as GoalTrackingMode,
  baseCurrency: 'irr' as 'irr' | 'usd',
  targetQuantity: 0,
  assetCode: '',
  targetValuePolicy: 'NOMINAL' as GoalTargetValuePolicy,
  inflationRate: 0,
  priceSource: '',
  contributionFrequency: 'monthly' as 'none' | 'weekly' | 'monthly' | 'salary-day' | 'custom',
  plannedContribution: 0,
  reminderPolicy: 'before-due' as 'none' | 'before-due' | 'every-week' | 'manual',
  commitmentMode: 'NONE' as GoalCommitmentMode,
  coolingOffPeriod: 0,
  targetDate: '',
  categoryId: '',
  priority: 'medium' as GoalPriority,
  icon: '🎯',
  color: '#22d3ee',
  note: '',
})
const recurringForm = reactive({
  title: '',
  type: 'expense' as RecurringItemType,
  amount: 0,
  categoryId: 'other' as CategoryKey,
  frequency: 'monthly' as RecurringFrequency,
  startDate: todayKey.value,
  endDate: '',
  dueDay: currentJalaliDate.day,
  paymentMethod: 'cash' as PaymentMethod,
  isSubscription: false,
  isActive: true,
  reminderDaysBefore: 3,
  note: '',
})
const purchaseForm = reactive({
  amount: 0,
  categoryId: 'other' as CategoryKey,
  date: todayKey.value,
  isEssential: false,
  paymentMethod: 'cash' as PaymentMethod,
  note: '',
})
const debtForm = reactive({
  title: '',
  type: 'loan' as BudgetyarDebtType,
  principalAmount: 0,
  remainingAmount: 0,
  interestRateAnnual: 0,
  minimumMonthlyPayment: 0,
  extraMonthlyPayment: 0,
  dueDay: currentJalaliDate.day,
  startDate: todayKey.value,
  targetPayoffDate: '',
  linkedInstallmentId: '',
  creditorName: '',
  priority: 'medium' as GoalPriority,
  isActive: true,
  note: '',
})
const categorizationRuleForm = reactive({
  title: '',
  isActive: true,
  matchType: 'contains' as CategorizationMatchType,
  pattern: '',
  minAmount: 0,
  maxAmount: 0,
  merchantName: '',
  categoryId: 'other' as CategoryKey,
  transactionType: '' as '' | TransactionType,
  paymentMethod: '' as '' | PaymentMethod,
  priority: 10,
  applyToExisting: false,
})
const installmentAmountInWords = computed(() => formatMoneyWords(installmentForm.amount))
const goalTargetAmountInWords = computed(() => formatGoalAmountWords(
  goalForm.targetAmount,
  goalForm.trackingMode === 'ASSET_FUNDING' ? 'irr' : goalForm.unit,
))
const goalSavedAmountInWords = computed(() => formatGoalAmountWords(
  goalForm.savedAmount,
  goalForm.trackingMode === 'ASSET_FUNDING' ? 'irr' : goalForm.unit,
))
const recurringAmountInWords = computed(() => formatMoneyWords(recurringForm.amount))
const purchaseAmountInWords = computed(() => formatMoneyWords(purchaseForm.amount))
const debtPrincipalAmountInWords = computed(() => formatMoneyWords(debtForm.principalAmount))
const debtRemainingAmountInWords = computed(() => formatMoneyWords(debtForm.remainingAmount))
const debtMinimumPaymentInWords = computed(() => formatMoneyWords(debtForm.minimumMonthlyPayment))
const ruleMinAmountInWords = computed(() => formatMoneyWords(categorizationRuleForm.minAmount))
const ruleMaxAmountInWords = computed(() => formatMoneyWords(categorizationRuleForm.maxAmount))
const installmentStartDatePickerValue = computed({
  get: () => jalaliInputToIso(installmentForm.startDate),
  set: (value: string | null) => {
    installmentForm.startDate = value ? isoToJalaliInput(value) : ''
  },
})
const goalTargetDatePickerValue = computed({
  get: () => (goalForm.targetDate ? jalaliInputToIso(goalForm.targetDate) : null),
  set: (value: string | null) => {
    goalForm.targetDate = value ? isoToJalaliInput(value) : ''
  },
})
const recurringStartDatePickerValue = computed({
  get: () => jalaliInputToIso(recurringForm.startDate),
  set: (value: string | null) => {
    recurringForm.startDate = value ? isoToJalaliInput(value) : ''
  },
})
const recurringEndDatePickerValue = computed({
  get: () => (recurringForm.endDate ? jalaliInputToIso(recurringForm.endDate) : null),
  set: (value: string | null) => {
    recurringForm.endDate = value ? isoToJalaliInput(value) : ''
  },
})
const purchaseDatePickerValue = computed({
  get: () => jalaliInputToIso(purchaseForm.date),
  set: (value: string | null) => {
    purchaseForm.date = value ? isoToJalaliInput(value) : todayKey.value
  },
})
const debtStartDatePickerValue = computed({
  get: () => jalaliInputToIso(debtForm.startDate),
  set: (value: string | null) => {
    debtForm.startDate = value ? isoToJalaliInput(value) : todayKey.value
  },
})
const debtTargetPayoffDatePickerValue = computed({
  get: () => (debtForm.targetPayoffDate ? jalaliInputToIso(debtForm.targetPayoffDate) : null),
  set: (value: string | null) => {
    debtForm.targetPayoffDate = value ? isoToJalaliInput(value) : ''
  },
})
const installPrompt = ref<InstallPromptEvent | null>(null)
const isStandalone = ref(false)
const isAndroidNative = ref(false)
const isNotificationsLoading = ref(false)
const bankApps = ref<BankAppOption[]>([])
const bankSuggestions = ref<BankNotificationSuggestion[]>([])
const selectedBankPackage = ref('')
const creditLimit = ref(0)
const creditAdjustments = ref<Record<string, number>>({})
const cashFlowMode = ref<CashFlowMode>('regular')
const themeMode = ref<ThemeMode>('dark')
const bankNotificationStatus = reactive<BankNotificationStatus>({
  isAndroid: false,
  isEnabled: false,
  selectedPackage: '',
  selectedAppLabel: '',
})
const today = computed(() => formatDisplayJalaliDate(currentJalaliDate))

const previousMonthPrefix = computed(() => getPreviousMonthPrefix(currentJalaliDate))
const currentMonthTransactions = computed(() => transactions.value.filter((item) => normalizeJalaliDate(item.date).startsWith(currentMonthPrefix.value)))
const previousMonthTransactions = computed(() => transactions.value.filter((item) => normalizeJalaliDate(item.date).startsWith(previousMonthPrefix.value)))
const currentWeekTransactions = computed(() =>
  transactions.value.filter((item) => {
    const date = normalizeJalaliDate(item.date)
    return date >= currentWeekStartKey.value && date <= currentWeekEndKey.value
  }),
)
const expenseTransactions = computed(() => currentMonthTransactions.value.filter((item) => normalizeJalaliDate(item.date) <= todayKey.value && item.type === 'expense' && item.sourceType !== 'credit-payment'))
const incomeTransactions = computed(() => currentMonthTransactions.value.filter((item) => normalizeJalaliDate(item.date) <= todayKey.value && item.type === 'income'))
const weeklyExpenseTransactions = computed(() => currentWeekTransactions.value.filter((item) => normalizeJalaliDate(item.date) <= todayKey.value && item.type === 'expense' && item.sourceType !== 'credit-payment'))
const weeklyIncomeTransactions = computed(() => currentWeekTransactions.value.filter((item) => normalizeJalaliDate(item.date) <= todayKey.value && item.type === 'income'))
const previousExpense = computed(() => previousMonthTransactions.value.filter((item) => item.type === 'expense' && item.sourceType !== 'credit-payment').reduce((sum, item) => sum + item.amount, 0))
const previousIncome = computed(() => previousMonthTransactions.value.filter((item) => item.type === 'income').reduce((sum, item) => sum + item.amount, 0))
const totalIncome = computed(() => incomeTransactions.value.reduce((sum, item) => sum + item.amount, 0))
const totalExpense = computed(() => expenseTransactions.value.reduce((sum, item) => sum + item.amount, 0))
const postedTransactions = computed(() => transactions.value.filter((item) => normalizeJalaliDate(item.date) <= todayKey.value))
const creditLedger = computed(() => getCreditLedger(postedTransactions.value))
const unappliedCreditPayments = computed(() => creditLedger.value.unapplied)
const outstandingCreditMonths = computed(() => creditMonths.value.filter((month) => month.remaining > 0))
const overdueCreditExpense = computed(() => outstandingCreditMonths.value
  .filter((month) => month.month < todayKey.value.slice(0, 7)).reduce((sum, month) => sum + month.remaining, 0))
const creditMonths = computed(() => applyCreditAdjustments(creditLedger.value.months, creditAdjustments.value))
const creditExpense = computed(() => creditMonths.value.reduce((sum, month) => sum + month.remaining, 0))
const creditRemaining = computed(() => Math.max(creditLimit.value - creditExpense.value, 0))
const cashExpense = computed(() => postedTransactions.value.filter((item) => item.type === 'expense' && (item.sourceType === 'credit-payment' || item.paymentMethod !== 'credit')).reduce((sum, item) => sum + item.amount, 0))
const cashBeforeCreditPayment = computed(() => postedTransactions.value.filter((item) => item.type === 'income').reduce((sum, item) => sum + item.amount, 0) - cashExpense.value)
const balanceAfterCreditPayment = computed(() => cashBeforeCreditPayment.value - creditExpense.value)
const loanedExpense = computed(() => expenseTransactions.value.filter((item) => item.isLoan).reduce((sum, item) => sum + item.amount, 0))
const essentialExpense = computed(() => expenseTransactions.value.filter((item) => item.isEssential !== false).reduce((sum, item) => sum + item.amount, 0))
const nonEssentialExpense = computed(() => expenseTransactions.value.filter((item) => item.isEssential === false).reduce((sum, item) => sum + item.amount, 0))
const weeklyIncome = computed(() => weeklyIncomeTransactions.value.reduce((sum, item) => sum + item.amount, 0))
const weeklyExpense = computed(() => weeklyExpenseTransactions.value.reduce((sum, item) => sum + item.amount, 0))
const weeklyCreditExpense = computed(() => weeklyExpenseTransactions.value.filter((item) => item.paymentMethod === 'credit').reduce((sum, item) => sum + item.amount, 0))
const weeklyBalance = computed(() => weeklyIncome.value - weeklyExpense.value)
const totalBudget = computed(() => budgets.value.reduce((sum, item) => sum + item.budget, 0))
const currentMonthWeekCount = computed(() => Math.ceil(currentMonthLength.value / 7))
const weeklyBudgetAllowance = computed(() => Math.round(totalBudget.value / Math.max(currentMonthWeekCount.value, 1)))
const balance = computed(() => balanceAfterCreditPayment.value)
const budgetUsage = computed(() => Math.round((totalExpense.value / Math.max(totalBudget.value, 1)) * 100))
const monthlySavings = computed(() => totalIncome.value - totalExpense.value)
const savingsPercent = computed(() => totalIncome.value > 0 ? Math.round(monthlySavings.value / totalIncome.value * 100) : 0)

const categoryTotals = computed(() =>
  categories.value.map((category) => ({
    ...category,
    spent: expenseTransactions.value
      .filter((item) => item.category === category.key)
      .reduce((sum, item) => sum + item.amount, 0),
    budget: budgets.value.find((goal) => goal.category === category.key)?.budget ?? 0,
  })),
)

const weeklyCategoryBudgets = computed(() =>
  categoryTotals.value
    .filter((item) => item.budget > 0)
    .map((item) => ({
      ...item,
      weeklyBudget: Math.round(item.budget / Math.max(currentMonthWeekCount.value, 1)),
    })),
)

const weeklyBudgetAnalysis = computed(() =>
  weeklyCategoryBudgets.value
    .map((item) => {
      const spentThisWeek = weeklyExpenseTransactions.value
        .filter((expense) => expense.category === item.key)
        .reduce((sum, expense) => sum + expense.amount, 0)
      const ratio = Math.round((spentThisWeek / Math.max(item.weeklyBudget, 1)) * 100)

      return {
        ...item,
        spentThisWeek,
        ratio,
        overAmount: Math.max(spentThisWeek - item.weeklyBudget, 0),
      }
    })
    .filter((item) => item.spentThisWeek > 0 && item.ratio >= 80)
    .sort((a, b) => b.ratio - a.ratio)
    .slice(0, 3),
)

const sortedCategoryTotals = computed(() => [...categoryTotals.value].sort((a, b) => b.spent - a.spent))
const visibleCategoryTotals = computed(() => sortedCategoryTotals.value.filter((item) => item.spent > 0).slice(0, 10))
const maxCategory = computed(() => sortedCategoryTotals.value.find((item) => item.spent > 0))
const safeMaxCategory = computed(() => maxCategory.value ?? getCategory('other'))
const highestExpense = computed<Transaction>(() => [...expenseTransactions.value].sort((a, b) => b.amount - a.amount)[0] ?? {
  id: 0,
  type: 'expense',
  title: 'بدون هزینه',
  amount: 0,
  date: currentMonthStartKey.value,
  category: 'other',
})
const lowestExpense = computed<Transaction>(() => [...expenseTransactions.value].sort((a, b) => a.amount - b.amount)[0] ?? {
  id: 0,
  type: 'expense',
  title: 'بدون هزینه',
  amount: 0,
  date: currentMonthStartKey.value,
  category: 'other',
})
const todayExpense = computed(() => expenseTransactions.value.filter((item) => normalizeJalaliDate(item.date) === todayKey.value).reduce((sum, item) => sum + item.amount, 0))
const todayIncome = computed(() => incomeTransactions.value.filter((item) => normalizeJalaliDate(item.date) === todayKey.value).reduce((sum, item) => sum + item.amount, 0))
const averageDailyExpense = computed(() => Math.round(totalExpense.value / Math.max(currentJalaliDate.day, 1)))
const latestExpenses = computed(() =>
  [...postedTransactions.value]
    .filter((item) => item.type === 'expense' && item.sourceType !== 'credit-payment')
    .sort((a, b) => normalizeJalaliDate(b.date).localeCompare(normalizeJalaliDate(a.date)) || b.id - a.id)
    .slice(0, 3),
)
const latestLoans = computed(() =>
  [...expenseTransactions.value]
    .filter((item) => item.isLoan)
    .sort((a, b) => normalizeJalaliDate(b.date).localeCompare(normalizeJalaliDate(a.date)) || b.id - a.id)
    .slice(0, 3),
)
const installmentSummaries = computed(() => {
  const scheduledCounts = new Map<number, number>()
  for (const month of installmentMonthlySchedule.value) {
    for (const item of month.items) {
      if (item.scheduledPaymentDate) scheduledCounts.set(item.planId, (scheduledCounts.get(item.planId) ?? 0) + 1)
    }
  }
  return installments.value
    .map((plan) => {
      const paidIndexes = getPaidInstallmentIndexes(plan)
      const scheduledCount = scheduledCounts.get(plan.id) ?? 0
      const paidCount = paidIndexes.length - scheduledCount
      const remainingCount = Math.max(plan.totalCount - paidCount, 0)
      const nextIndex = getNextUnpaidInstallmentIndex(plan)
      const nextDueDate = nextIndex >= 0 ? getInstallmentDueDate(plan, nextIndex) : ''
      const status = nextIndex < 0 && scheduledCount ? 'scheduled' : getInstallmentStatus(plan)

      return {
        ...plan,
        paidIndexes,
        paidCount,
        lastPaidIndex: paidIndexes.at(-1) ?? -1,
        remainingCount,
        nextDueDate,
        status,
        statusLabel: getInstallmentStatusLabel(status),
      }
    })
    .sort((a, b) => {
      if (!a.nextDueDate) return 1
      if (!b.nextDueDate) return -1
      return a.nextDueDate.localeCompare(b.nextDueDate)
    })
})
const installmentMonthlySchedule = computed(() => {
  const months = new Map<string, Array<{
    id: string
    planId: number
    installmentIndex: number
    title: string
    amount: number
    dueDate: string
    isPaid: boolean
    scheduledPaymentDate?: string
  }>>()

  installments.value.forEach((plan) => {
    const paidIndexes = new Set(getPaidInstallmentIndexes(plan))
    for (let index = 0; index < plan.totalCount; index += 1) {
      const dueDate = getInstallmentDueDate(plan, index)
      const month = dueDate.slice(0, 7)
      const items = months.get(month) ?? []
      const recorded = paidIndexes.has(index)
      const payments = recorded ? transactions.value.filter((item) =>
        item.type === 'expense' && item.sourceType === 'installment' && item.sourceId === String(plan.id)
          && (item.installmentIndex === index || (item.installmentIndex === undefined && item.sourceDate === dueDate)),
      ) : []
      const postedPayment = payments.find((item) => normalizeJalaliDate(item.date) <= todayKey.value)
      const scheduledPayment = postedPayment ? undefined : payments[0]

      items.push({
        id: `${plan.id}-${index}`,
        planId: plan.id,
        installmentIndex: index,
        title: plan.title,
        amount: (postedPayment ?? scheduledPayment)?.amount ?? plan.amount,
        dueDate,
        isPaid: recorded && !scheduledPayment,
        scheduledPaymentDate: scheduledPayment && normalizeJalaliDate(scheduledPayment.date),
      })
      months.set(month, items)
    }
  })

  return [...months.entries()]
    .sort(([firstMonth], [secondMonth]) => firstMonth.localeCompare(secondMonth))
    .map(([month, items]) => ({
      month,
      items: items.sort((first, second) => first.dueDate.localeCompare(second.dueDate)),
      total: items.reduce((sum, item) => sum + item.amount, 0),
      paid: items.filter((item) => item.isPaid).reduce((sum, item) => sum + item.amount, 0),
      remaining: items.filter((item) => !item.isPaid).reduce((sum, item) => sum + item.amount, 0),
    }))
})
const activeInstallmentSummaries = computed(() => installmentSummaries.value.filter((item) => item.status !== 'completed'))
const overdueInstallments = computed(() => activeInstallmentSummaries.value.filter((item) => item.status === 'overdue'))
const upcomingInstallments = computed(() => activeInstallmentSummaries.value.filter((item) => item.status === 'upcoming').slice(0, 3))
const unpaidInstallmentOccurrences = computed(() =>
  installmentMonthlySchedule.value.flatMap((month) => month.items).filter((item) => !item.isPaid),
)
const dueInstallmentsThisMonth = computed(() =>
  unpaidInstallmentOccurrences.value.filter((item) => item.dueDate >= currentMonthStartKey.value && item.dueDate <= currentMonthEndKey.value),
)
const monthlyInstallmentDue = computed(() => dueInstallmentsThisMonth.value.reduce((sum, item) => sum + item.amount, 0))
const commitmentInstallmentDue = computed(() =>
  unpaidInstallmentOccurrences.value
    .filter((item) => item.dueDate <= currentMonthEndKey.value)
    .reduce((sum, item) => sum + item.amount, 0),
)
const currentDebtDues = computed(() => getManualDebtDues(currentMonthEndKey.value))
const commitmentPlanDue = computed(() => commitmentInstallmentDue.value + currentDebtDues.value.reduce((sum, item) => sum + item.amount, 0))
const balanceAfterCommitments = computed(() => balanceAfterCreditPayment.value - commitmentPlanDue.value)
const balanceDeductionBreakdown = computed<Array<{ label: string; amount: number; creditMonth?: string }>>(() => [
  { label: 'هزینه‌ها و پرداخت‌های نقدی ثبت‌شده', amount: cashExpense.value },
  ...creditMonths.value.filter((month) => month.remaining > 0).map((month) => ({
    label: `اعتبار پرداخت‌نشده ${month.month}`,
    amount: month.remaining,
    creditMonth: month.month,
  })),
  ...currentDebtDues.value.map((item) => ({ label: `‏پرداخت بدهی «${item.title}» · ${item.date}`, amount: item.amount })),
  ...unpaidInstallmentOccurrences.value
    .filter((item) => item.dueDate <= currentMonthEndKey.value)
    .map((item) => ({
      label: `قسط پرداخت‌نشده «${item.title}» · ${item.dueDate}`,
      amount: item.amount,
    })),
].filter((item) => item.amount > 0))
const activeGoals = computed(() => goals.value.filter((goal) => !goal.isArchived))
const archivedGoals = computed(() => goals.value.filter((goal) => goal.isArchived))
const activeGoalSnapshots = computed(() =>
  activeGoals.value.map((goal) => ({
    goal,
    snapshot: calculateGoalSnapshot(goal, goalTransactions.value, marketRates.value, todayKey.value),
  })),
)
const archivedGoalSnapshots = computed(() =>
  archivedGoals.value.map((goal) => ({
    goal,
    snapshot: calculateGoalSnapshot(goal, goalTransactions.value, marketRates.value, todayKey.value),
  })),
)
const totalGoalsTarget = computed(() => activeGoalSnapshots.value.reduce((sum, item) => sum + (item.snapshot.currentRequiredAmount ?? item.goal.targetAmount), 0))
const totalGoalsSaved = computed(() => activeGoalSnapshots.value.reduce((sum, item) => sum + item.snapshot.netSavedAmount, 0))
const totalGoalsRemaining = computed(() => activeGoalSnapshots.value.reduce((sum, item) => sum + item.snapshot.remainingAmount, 0))
const nearestGoal = computed(() =>
  [...activeGoalSnapshots.value]
    .sort((a, b) => b.snapshot.progressPercent - a.snapshot.progressPercent || (a.goal.targetDate || '9999/99/99').localeCompare(b.goal.targetDate || '9999/99/99'))[0]?.goal,
)
const activeRecurringItems = computed(() => recurringItems.value.filter((item) => item.isActive))
const recurringSummaries = computed(() =>
  recurringItems.value
    .map((item) => {
      const nextDueDate = getRecurringNextDueDate(item)
      const status = getRecurringStatus(item)
      const daysUntilDue = nextDueDate ? getDaysUntilDue(nextDueDate) : null
      const monthlyAmount = getMonthlyRecurringAmount(item)

      return {
        ...item,
        nextDueDate,
        daysUntilDue,
        monthlyAmount,
        status,
        statusLabel: getRecurringStatusLabel(status),
      }
    })
    .sort((a, b) => {
      if (!a.nextDueDate) return 1
      if (!b.nextDueDate) return -1
      return a.nextDueDate.localeCompare(b.nextDueDate)
    }),
)
const dueRecurringItems = computed(() => recurringSummaries.value.filter((item) => item.status === 'due'))
const overdueRecurringItems = computed(() => recurringSummaries.value.filter((item) => item.status === 'overdue'))
const upcomingRecurringItems = computed(() => recurringSummaries.value.filter((item) => item.status === 'upcoming').slice(0, 5))
const upcomingExpenseItems = computed(() => [
  ...recurringSummaries.value
    .filter((item) => item.isActive && item.type === 'expense' && item.nextDueDate)
    .map((item) => ({
      id: `recurring-${item.id}`,
      title: item.title,
      amount: item.amount,
      date: item.nextDueDate,
      icon: item.categoryId ? getCategory(item.categoryId).icon : '🔁',
      typeLabel: item.isSubscription ? 'اشتراک' : 'پرداخت دوره‌ای',
      status: item.status,
      statusLabel: item.statusLabel,
      path: '/recurring',
    })),
  ...activeInstallmentSummaries.value
    .filter((item) => item.nextDueDate)
    .map((item) => ({
      id: `installment-${item.id}`,
      title: item.title,
      amount: item.amount,
      date: item.nextDueDate,
      icon: '🧾',
      typeLabel: 'قسط',
      status: item.status,
      statusLabel: item.statusLabel,
      path: '/installments',
    })),
].sort((a, b) => a.date.localeCompare(b.date)))
const monthlyRecurringIncomeTotal = computed(() => activeRecurringItems.value.filter((item) => item.type === 'income').reduce((sum, item) => sum + getMonthlyRecurringAmount(item), 0))
const monthlyRecurringExpenseTotal = computed(() => activeRecurringItems.value.filter((item) => item.type === 'expense').reduce((sum, item) => sum + getMonthlyRecurringAmount(item), 0))
const monthlySubscriptionsTotal = computed(() => activeRecurringItems.value.filter((item) => item.type === 'expense' && item.isSubscription).reduce((sum, item) => sum + getMonthlyRecurringAmount(item), 0))
const annualSubscriptionsTotal = computed(() => monthlySubscriptionsTotal.value * 12)
const subscriptionSummaries = computed(() => recurringSummaries.value.filter((item) => item.isSubscription))
const generalRecurringSummaries = computed(() => recurringSummaries.value.filter((item) => !item.isSubscription))
const activeSubscriptionSummaries = computed(() => subscriptionSummaries.value.filter((item) => item.isActive))
const nearDueSubscriptions = computed(() => subscriptionSummaries.value.filter((item) => item.status === 'due' || item.status === 'upcoming' || item.status === 'overdue'))
function forecastDays(openingBalance: number, purchase?: Transaction) {
  return buildCashflowTimeline({
    startDate: todayKey.value,
    days: getForecastDayCount(),
    openingBalance,
    events: getCashflowEvents(purchase),
    lowBalanceThreshold: Math.max(weeklyBudgetAllowance.value, 1),
  })
}
const cashflowForecastDays = computed(() => forecastDays(balanceAfterCreditPayment.value))
const projectedEndOfMonthBalance = computed(() => cashflowForecastDays.value.at(-1)?.projectedBalance ?? balanceAfterCreditPayment.value)
const lowestProjectedBalance = computed(() => cashflowForecastDays.value.reduce((lowest, day) => Math.min(lowest, day.projectedBalance), balanceAfterCreditPayment.value))
const cashflowRiskLevel = computed<CashflowRiskLevel>(() => getCashflowRiskLevel(cashflowForecastDays.value, creditExpense.value > creditLimit.value && creditLimit.value > 0))
const cashflowWarnings = computed(() => {
  const warnings: string[] = []
  if (lowestProjectedBalance.value < 0) warnings.push('احتمال کمبود نقدینگی تا پایان دوره وجود دارد.')
  if (overdueInstallments.value.length) warnings.push('قسط عقب‌افتاده داری.')
  if (dueRecurringItems.value.length || overdueRecurringItems.value.length) warnings.push('پرداخت تکراری نزدیک سررسید است.')
  if (weeklyBudgetAnalysis.value.length) warnings.push('فشار بودجه‌ای در چند دسته دیده می‌شود.')

  return warnings
})
function dailySpendLimit(opening: number, days: CashflowForecastDay[]) {
  const count = Math.max(days.length, 1)
  const knownExpense = days.reduce((sum, day) => sum + day.expense - day.plannedBudgetExpense, 0)
  const goalReserve = activeGoals.value.reduce((sum, goal) => sum + Math.min(
    getGoalRemainingAmount(goal), Math.ceil(getGoalSuggestedWeeklySaving(goal) * count / 7),
  ), 0)
  return Math.max(0, Math.floor((opening - knownExpense - goalReserve) / count))
}
const safeDailySpend = computed(() => dailySpendLimit(balanceAfterCreditPayment.value, cashflowForecastDays.value))
const safeWeeklySpend = computed(() => safeDailySpend.value * Math.min(7, cashflowForecastDays.value.length))
const purchaseDecision = computed(() => buildPurchaseDecision())
const installmentBalances = computed(() => {
  const balances = new Map(installments.value.map((plan) => [String(plan.id), 0]))
  for (const item of unpaidInstallmentOccurrences.value) {
    const id = String(item.planId)
    balances.set(id, (balances.get(id) ?? 0) + item.amount)
  }
  return balances
})
const activeDebts = computed(() => debts.value.filter((debt) => debt.isActive).map((debt) => {
  const scheduled = debt.linkedInstallmentId && installmentBalances.value.get(debt.linkedInstallmentId)
  return typeof scheduled === 'number' ? { ...debt, remainingAmount: scheduled } : debt
}))
const independentDebts = computed(() => activeDebts.value.filter((debt) => !installmentBalances.value.has(debt.linkedInstallmentId ?? '')))
const totalDebtRemaining = computed(() => independentDebts.value.reduce((sum, debt) => sum + debt.remainingAmount, 0)
  + creditExpense.value + unpaidInstallmentOccurrences.value.reduce((sum, item) => sum + item.amount, 0))
const totalMinimumDebtPayments = computed(() => activeDebts.value.reduce((sum, debt) => sum + Math.min(debt.remainingAmount, debt.minimumMonthlyPayment), 0))
const totalExtraDebtPayments = computed(() => activeDebts.value.reduce((sum, debt) => sum + Math.min(
  Math.max(0, debt.remainingAmount - debt.minimumMonthlyPayment), debt.extraMonthlyPayment ?? 0,
), 0))
const monthlyRecordedDebtPayments = computed(() => {
  const paid = new Map<string, number>()
  for (const item of expenseTransactions.value) {
    if (item.sourceType === 'manual' && item.sourceId) paid.set(item.sourceId, (paid.get(item.sourceId) ?? 0) + item.amount)
  }
  return paid
})
const monthlyDebtPayments = computed(() => {
  const schedule = installmentMonthlySchedule.value.find((row) => row.month === todayKey.value.slice(0, 7))
  const recorded = [...monthlyRecordedDebtPayments.value.values()].reduce((sum, amount) => sum + amount, 0)
  return recorded + (schedule?.total ?? 0) + currentDebtDues.value.reduce((sum, item) => sum + item.amount, 0)
})
const snowballDebtPlan = computed(() => calculateDebtPayoffPlan('snowball'))
const avalancheDebtPlan = computed(() => calculateDebtPayoffPlan('avalanche'))
const selectedDebtPayoffPlan = computed(() => (selectedDebtStrategy.value === 'snowball' ? snowballDebtPlan.value : avalancheDebtPlan.value))
const recommendedDebtStrategy = computed<DebtPayoffStrategy | null>(() => {
  const snowball = snowballDebtPlan.value
  const avalanche = avalancheDebtPlan.value
  if (!snowball.order.length || (snowball.monthsToPayoff === null && avalanche.monthsToPayoff === null)) return null
  return avalanche.monthsToPayoff !== null && (snowball.monthsToPayoff === null || avalanche.totalInterest < snowball.totalInterest)
    ? 'avalanche' : 'snowball'
})
const debtFreedomDate = computed(() => {
  const months = selectedDebtPayoffPlan.value.monthsToPayoff
  return months ? formatJalaliInputDate(addJalaliMonths(currentJalaliDate, months)) : '—'
})
const estimatedInterestSavings = computed(() => snowballDebtPlan.value.monthsToPayoff === null || avalancheDebtPlan.value.monthsToPayoff === null
  ? null : Math.max(0, snowballDebtPlan.value.totalInterest - avalancheDebtPlan.value.totalInterest))
const nextDebtDue = computed(() =>
  [...activeDebts.value]
    .filter((debt) => debt.remainingAmount > 0 && debt.dueDay)
    .sort((a, b) => (a.dueDay ?? 31) - (b.dueDay ?? 31))[0],
)
const activeCategorizationRules = computed(() =>
  [...categorizationRules.value]
    .filter((rule) => rule.isActive)
    .sort((a, b) => a.priority - b.priority),
)
const suggestedCategorizationRules = computed(() => suggestCategorizationRules())
const recentMonthlyIncome = computed(() => getRecentMonthlyIncome(incomeSettings.value.historyMonths))
const irregularIncomeBudget = computed(() => calculateIrregularIncomeBudget(recentMonthlyIncome.value, incomeSettings.value))
const averageMonthlyIncome = computed(() => irregularIncomeBudget.value.averageMonthlyIncome)
const lowestRecentMonthlyIncome = computed(() => irregularIncomeBudget.value.lowestRecentMonthlyIncome)
const highestRecentMonthlyIncome = computed(() => irregularIncomeBudget.value.highestRecentMonthlyIncome)
const incomeVolatilityPercent = computed(() => irregularIncomeBudget.value.incomeVolatilityPercent)
const recommendedBudgetBase = computed(() => irregularIncomeBudget.value.recommendedBudgetBase)
const recommendedEssentialBudget = computed(() => irregularIncomeBudget.value.recommendedEssentialBudget)
const recommendedSavingBudget = computed(() => irregularIncomeBudget.value.recommendedSavingBudget)
const recommendedFlexibleBudget = computed(() => irregularIncomeBudget.value.recommendedFlexibleBudget)
const badMonthReserveSuggestion = computed(() => irregularIncomeBudget.value.badMonthReserveSuggestion)
const irregularIncomeWarnings = computed(() => irregularIncomeBudget.value.warnings.map(getIncomeWarningLabel))
const financialHealthScore = computed(() => {
  const monthlyPosted = postedTransactions.value.filter((item) => normalizeJalaliDate(item.date).startsWith(currentMonthPrefix.value))
  const monthlyIncome = monthlyPosted.filter((item) => item.type === 'income').reduce((sum, item) => sum + item.amount, 0)
  const monthlyExpense = monthlyPosted.filter((item) => item.type === 'expense' && item.sourceType !== 'credit-payment').reduce((sum, item) => sum + item.amount, 0)
  return calculateFinancialHealthScore({
    monthlyIncome: monthlyIncome || averageMonthlyIncome.value,
    monthlyExpense,
    monthlySavings: monthlyIncome - monthlyExpense,
    totalBudget: totalBudget.value,
    overBudgetCategoryCount: categoryTotals.value.filter((item) => item.budget > 0 && item.spent > item.budget).length,
    categoryCount: categoryTotals.value.filter((item) => item.budget > 0).length,
    monthlyDebtPayments: monthlyDebtPayments.value,
    projectedBalance: projectedEndOfMonthBalance.value,
    nonEssentialExpense: nonEssentialExpense.value,
    goalsSaved: totalGoalsSaved.value,
  }, todayKey.value)
})
const financialHealthLevel = computed(() => financialHealthScore.value.level)
const financialHealthSuggestions = computed(() => financialHealthScore.value.suggestions)
const financialHealthWarnings = computed(() => financialHealthScore.value.warnings)
const financialHealthStrengths = computed(() => financialHealthScore.value.strengths)

const filteredTransactions = computed(() => {
  const normalizedQuery = query.value.trim()
  const selectedMonthIndex = months.indexOf(selectedMonth.value) + 1
  const selectedYearNumber = selectedYear.value === 'همه' ? '' : normalizeDigits(selectedYear.value)
  const selectedMonthNumber = selectedMonthIndex > 0 ? String(selectedMonthIndex).padStart(2, '0') : ''

  return transactions.value.filter((item) => {
    const itemDate = normalizeJalaliDate(item.date)
    const itemCats = item.type === 'expense' ? getTransactionCategories(item) : []
    const categoryLabels = item.type === 'income'
      ? ['درآمد']
      : itemCats.map((catKey) => getCategory(catKey).label)
    const tagLabels = (item.tags ?? []).map((key) => getTag(key)?.label ?? '')
    const matchesQuery = !normalizedQuery || `${item.title} ${categoryLabels.join(' ')} ${tagLabels.join(' ')} ${item.loanPerson ?? ''} ${item.description ?? ''}`.includes(normalizedQuery)
    const matchesCategory = selectedCategory.value === 'همه' || categoryLabels.includes(selectedCategory.value)
    const matchesType =
      selectedType.value === 'همه' ||
      (selectedType.value === 'درآمد' && item.type === 'income') ||
      (selectedType.value === 'هزینه' && item.type === 'expense')
    const matchesStart = !dateRange.start || itemDate >= normalizeJalaliDate(dateRange.start)
    const matchesEnd = !dateRange.end || itemDate <= normalizeJalaliDate(dateRange.end)
    const matchesYear = !selectedYearNumber || itemDate.startsWith(`${selectedYearNumber}/`)
    const matchesMonth = !selectedMonthNumber || itemDate.slice(5, 7) === selectedMonthNumber
    return matchesQuery && matchesCategory && matchesType && matchesYear && matchesMonth && matchesStart && matchesEnd
  }).sort((a, b) => normalizeJalaliDate(b.date).localeCompare(normalizeJalaliDate(a.date)) || b.id - a.id)
})

const dailyTrend = computed(() => {
  const days = getTrendDays()
  const monthlyExpenses = expenseTransactions.value.filter((item) => normalizeJalaliDate(item.date).startsWith(currentMonthPrefix.value))
  const monthlyIncomes = incomeTransactions.value.filter((item) => normalizeJalaliDate(item.date).startsWith(currentMonthPrefix.value))

  return days.map((day) => {
    const spent = monthlyExpenses
      .filter((item) => getJalaliInputDay(item.date) <= day)
      .reduce((sum, item) => sum + item.amount, 0)
    const income = monthlyIncomes
      .filter((item) => getJalaliInputDay(item.date) <= day)
      .reduce((sum, item) => sum + item.amount, 0)

    return { label: toPersianNumber(day), expense: spent, balance: Math.max(0, income - spent) }
  })
})

const hasExpenseData = computed(() => totalExpense.value > 0)
const chartFontFamily = "'Vazirmatn Variable', Vazirmatn, Tahoma, sans-serif"
const moneyInputFormatter = new Intl.NumberFormat('fa-IR', {
  maximumFractionDigits: 0,
  useGrouping: true,
})
const chartTextColor = () => (themeMode.value === 'light' ? '#334155' : themeMode.value === 'forest' ? '#ede9fe' : '#cbd5e1')
const chartMutedColor = () => (themeMode.value === 'light' ? '#64748b' : themeMode.value === 'forest' ? '#aaa1c2' : '#94a3b8')
const chartGridColor = () => (themeMode.value === 'light' ? 'rgba(15, 23, 42, .1)' : themeMode.value === 'forest' ? 'rgba(221, 214, 254, .1)' : 'rgba(255, 255, 255, .08)')
const chartTooltipBackground = () => (themeMode.value === 'light' ? 'rgba(255, 255, 255, .96)' : themeMode.value === 'forest' ? 'rgba(29, 24, 50, .97)' : 'rgba(15, 23, 42, .94)')
const chartTooltipBodyColor = () => (themeMode.value === 'light' ? '#0f172a' : themeMode.value === 'forest' ? '#f5f3ff' : '#f8fafc')

const expenseShareChartData = computed<ChartData<'doughnut'>>(() => {
  const items = visibleCategoryTotals.value

  return {
    labels: hasExpenseData.value ? items.map((item) => `${item.icon} ${item.label}`) : ['بدون داده'],
    datasets: [
      {
        data: hasExpenseData.value ? items.map((item) => item.spent) : [1],
        backgroundColor: hasExpenseData.value ? items.map((item) => item.color) : ['rgba(255, 255, 255, .12)'],
        borderColor: 'rgba(15, 23, 42, .78)',
        borderWidth: 2,
        hoverOffset: 8,
      },
    ],
  }
})

const categoryBarChartData = computed<ChartData<'bar'>>(() => {
  const items = sortedCategoryTotals.value.slice(0, 10)

  return {
    labels: items.map((item) => `${item.icon} ${item.label}`),
    datasets: [
      {
        label: 'هزینه',
        data: items.map((item) => item.spent),
        backgroundColor: items.map((item) => item.color),
        borderRadius: 10,
        borderSkipped: false,
      },
    ],
  }
})

const trendLineChartData = computed<ChartData<'line'>>(() => ({
  labels: dailyTrend.value.map((point) => point.label),
  datasets: [
    {
      label: 'هزینه تجمعی',
      data: dailyTrend.value.map((point) => point.expense),
      borderColor: '#22d3ee',
      backgroundColor: 'rgba(34, 211, 238, .16)',
      pointBackgroundColor: '#22d3ee',
      pointBorderColor: '#0f172a',
      pointHoverRadius: 6,
      pointRadius: 4,
      fill: true,
      tension: .36,
    },
    {
      label: 'باقی‌مانده',
      data: dailyTrend.value.map((point) => point.balance),
      borderColor: '#a78bfa',
      backgroundColor: 'rgba(167, 139, 250, .1)',
      pointBackgroundColor: '#a78bfa',
      pointBorderColor: '#0f172a',
      pointHoverRadius: 6,
      pointRadius: 4,
      fill: false,
      tension: .36,
    },
  ],
}))

const dailyExpensePoints = computed(() => {
  const monthlyExpenses = expenseTransactions.value.filter((item) => normalizeJalaliDate(item.date).startsWith(currentMonthPrefix.value))

  return Array.from({ length: currentMonthLength.value }, (_, index) => {
    const day = index + 1
    const expense = monthlyExpenses
      .filter((item) => getJalaliInputDay(item.date) === day)
      .reduce((sum, item) => sum + item.amount, 0)

    return { label: toPersianNumber(day), expense }
  })
})

const weeklyFlowPoints = computed(() =>
  Array.from({ length: 7 }, (_, index) => {
    const date = addJalaliDays(currentWeekRange.value.start, index)
    const dateKey = formatJalaliInputDate(date)
    const label = getWeekdayLabel(date)
    const expense = weeklyExpenseTransactions.value
      .filter((item) => normalizeJalaliDate(item.date) === dateKey)
      .reduce((sum, item) => sum + item.amount, 0)
    const income = weeklyIncomeTransactions.value
      .filter((item) => normalizeJalaliDate(item.date) === dateKey)
      .reduce((sum, item) => sum + item.amount, 0)

    return { label, expense, income }
  }),
)

const budgetAnalysisItems = computed(() =>
  [...categoryTotals.value]
    .filter((item) => item.budget > 0)
    .sort((a, b) => progressPercent(b.spent, b.budget) - progressPercent(a.spent, a.budget))
    .slice(0, 10),
)

const statsExpenseMixChartData = computed<ChartData<'polarArea'>>(() => {
  const items = visibleCategoryTotals.value

  return {
    labels: hasExpenseData.value ? items.map((item) => `${item.icon} ${item.label}`) : ['بدون داده'],
    datasets: [
      {
        data: hasExpenseData.value ? items.map((item) => item.spent) : [1],
        backgroundColor: hasExpenseData.value ? items.map((item) => `${item.color}cc`) : ['rgba(255, 255, 255, .12)'],
        borderColor: hasExpenseData.value ? items.map((item) => item.color) : ['rgba(255, 255, 255, .18)'],
        borderWidth: 1,
      },
    ],
  }
})

const statsBudgetUsageChartData = computed<ChartData<'bar'>>(() => ({
  labels: budgetAnalysisItems.value.map((item) => `${item.icon} ${item.label}`),
  datasets: [
    {
      label: 'مصرف شده',
      data: budgetAnalysisItems.value.map((item) => Math.min(item.spent, item.budget || item.spent)),
      backgroundColor: '#22d3ee',
      borderRadius: 8,
      borderSkipped: false,
      stack: 'budget',
    },
    {
      label: 'مانده بودجه',
      data: budgetAnalysisItems.value.map((item) => Math.max(item.budget - item.spent, 0)),
      backgroundColor: 'rgba(148, 163, 184, .26)',
      borderRadius: 8,
      borderSkipped: false,
      stack: 'budget',
    },
    {
      label: 'بیش از بودجه',
      data: budgetAnalysisItems.value.map((item) => Math.max(item.spent - item.budget, 0)),
      backgroundColor: '#fb7185',
      borderRadius: 8,
      borderSkipped: false,
      stack: 'over',
    },
  ],
}))

const statsDailyExpenseChartData = computed<ChartData<'line'>>(() => ({
  labels: dailyExpensePoints.value.map((point) => point.label),
  datasets: [
    {
      label: 'خرج روزانه',
      data: dailyExpensePoints.value.map((point) => point.expense),
      borderColor: '#22d3ee',
      backgroundColor: 'rgba(34, 211, 238, .18)',
      pointBackgroundColor: '#22d3ee',
      pointBorderColor: '#0f172a',
      pointRadius: 3,
      pointHoverRadius: 6,
      fill: true,
      tension: .32,
    },
    {
      label: 'میانگین روزانه',
      data: dailyExpensePoints.value.map(() => averageDailyExpense.value),
      borderColor: '#facc15',
      borderDash: [7, 6],
      pointRadius: 0,
      fill: false,
      tension: 0,
    },
  ],
}))

const statsWeeklyFlowChartData = computed<ChartData<'bar'>>(() => ({
  labels: weeklyFlowPoints.value.map((point) => point.label),
  datasets: [
    {
      label: 'درآمد هفتگی',
      data: weeklyFlowPoints.value.map((point) => point.income),
      backgroundColor: '#34d399',
      borderRadius: 8,
      borderSkipped: false,
    },
    {
      label: 'هزینه هفتگی',
      data: weeklyFlowPoints.value.map((point) => point.expense),
      backgroundColor: '#fb7185',
      borderRadius: 8,
      borderSkipped: false,
    },
  ],
}))

const statsCashFlowChartData = computed<ChartData<'bar'>>(() => {
  if (cashFlowMode.value === 'afterCredit') {
    return {
      labels: ['پول کل', 'بدهی اعتبار', 'مانده واقعی'],
      datasets: [
        {
          label: 'بعد از پرداخت اعتبار',
          data: [cashBeforeCreditPayment.value, creditExpense.value, balanceAfterCreditPayment.value],
          backgroundColor: ['#34d399', '#fb7185', '#60a5fa'],
          borderRadius: 12,
          borderSkipped: false,
        },
      ],
    }
  }

  if (cashFlowMode.value === 'afterCommitments') {
    return {
      labels: ['پول کل', 'بدهی اعتبار', '‏اقساط و بدهی ماهانه', 'مانده واقعی'],
      datasets: [
        {
          label: 'بعد از تعهدات',
          data: [cashBeforeCreditPayment.value, creditExpense.value, commitmentPlanDue.value, balanceAfterCommitments.value],
          backgroundColor: ['#34d399', '#fb7185', '#facc15', '#60a5fa'],
          borderRadius: 12,
          borderSkipped: false,
        },
      ],
    }
  }

  return {
    labels: ['درآمد', 'هزینه', 'پس‌انداز'],
    datasets: [
      {
        label: currentMonthYear.value,
        data: [totalIncome.value, totalExpense.value, monthlySavings.value],
        backgroundColor: ['#34d399', '#fb7185', '#60a5fa'],
        borderRadius: 12,
        borderSkipped: false,
      },
    ],
  }
})

const statsEssentialChartData = computed<ChartData<'doughnut'>>(() => ({
  labels: ['ضروری', 'غیرضروری'],
  datasets: [{
    data: [essentialExpense.value, nonEssentialExpense.value],
    backgroundColor: ['#34d399', '#fb7185'],
    borderColor: 'rgba(15, 23, 42, .78)',
    borderWidth: 2,
    hoverOffset: 8,
  }],
}))

const statsPaymentMethodChartData = computed<ChartData<'bar'>>(() => {
  const cash = expenseTransactions.value.filter((item) => item.paymentMethod !== 'credit').reduce((sum, item) => sum + item.amount, 0)
  const credit = expenseTransactions.value.filter((item) => item.paymentMethod === 'credit').reduce((sum, item) => sum + item.amount, 0)
  return {
    labels: ['نقدی / کارت', 'اعتباری'],
    datasets: [{
      label: 'هزینه',
      data: [cash, credit],
      backgroundColor: ['#60a5fa', '#a78bfa'],
      borderRadius: 10,
      borderSkipped: false,
    }],
  }
})

const monthlyTrendPoints = computed(() =>
  Array.from({ length: 6 }, (_, index) => {
    const date = addJalaliMonths(currentJalaliDate, index - 5)
    const prefix = getJalaliMonthPrefix(date)
    const monthTransactions = postedTransactions.value.filter((item) => normalizeJalaliDate(item.date).startsWith(prefix))
    const income = monthTransactions.filter((item) => item.type === 'income').reduce((sum, item) => sum + item.amount, 0)
    const expense = monthTransactions.filter((item) => item.type === 'expense' && item.sourceType !== 'credit-payment').reduce((sum, item) => sum + item.amount, 0)

    return {
      label: months[date.month - 1],
      income,
      expense,
      saving: income - expense,
    }
  }),
)

const hasMonthlyTrendData = computed(() => monthlyTrendPoints.value.some((point) => point.income > 0 || point.expense > 0))
const commitmentTotal = computed(() => creditExpense.value + commitmentPlanDue.value)
const flexibleAfterCommitments = computed(() => Math.max(balanceAfterCommitments.value, 0))

const statsMonthlyTrendChartData = computed<ChartData<'line'>>(() => ({
  labels: monthlyTrendPoints.value.map((point) => point.label),
  datasets: [
    {
      label: 'درآمد',
      data: monthlyTrendPoints.value.map((point) => point.income),
      borderColor: '#34d399',
      backgroundColor: 'rgba(52, 211, 153, .12)',
      pointBackgroundColor: '#34d399',
      pointBorderColor: '#0f172a',
      fill: false,
      tension: .32,
    },
    {
      label: 'هزینه',
      data: monthlyTrendPoints.value.map((point) => point.expense),
      borderColor: '#fb7185',
      backgroundColor: 'rgba(251, 113, 133, .12)',
      pointBackgroundColor: '#fb7185',
      pointBorderColor: '#0f172a',
      fill: false,
      tension: .32,
    },
    {
      label: 'مانده',
      data: monthlyTrendPoints.value.map((point) => point.saving),
      borderColor: '#60a5fa',
      backgroundColor: 'rgba(96, 165, 250, .16)',
      pointBackgroundColor: '#60a5fa',
      pointBorderColor: '#0f172a',
      fill: true,
      tension: .32,
    },
  ],
}))

const statsCommitmentChartData = computed<ChartData<'doughnut'>>(() => ({
  labels: ['اعتبار باز', '‏اقساط و بدهی تا پایان ماه', 'قابل‌خرج'],
  datasets: [{
    data: [
      creditExpense.value,
      commitmentPlanDue.value,
      flexibleAfterCommitments.value,
    ],
    backgroundColor: ['#fb7185', '#facc15', '#34d399'],
    borderColor: 'rgba(15, 23, 42, .78)',
    borderWidth: 2,
    hoverOffset: 8,
  }],
}))

const incomeChangePercent = computed(() => getChangePercent(totalIncome.value, previousIncome.value))
const expenseChangePercent = computed(() => getChangePercent(totalExpense.value, previousExpense.value))
const projectedSavings = computed(() => {
  const elapsedDays = Math.max(currentJalaliDate.day, 1)
  const projectedExpense = Math.round((totalExpense.value / elapsedDays) * currentMonthLength.value)

  return Math.max(0, totalIncome.value - projectedExpense)
})

const summaryLines = computed(() => [
  ...(totalBudget.value > 0 ? [`این ماه ${toPersianNumber(budgetUsage.value)}٪ بودجه مصرف شده است.`] : []),
  hasExpenseData.value ? `بیشترین هزینه مربوط به ${safeMaxCategory.value.label ?? 'بدون دسته'} بوده است.` : 'هنوز هزینه‌ای برای این ماه ثبت نشده است.',
  formatChangeSentence(expenseChangePercent.value, 'هزینه نسبت به ماه قبل افزایش داشته است.', 'هزینه نسبت به ماه قبل کمتر شده است.', 'هزینه نسبت به ماه قبل تغییری نکرده است.'),
])

const insights = computed(() => [
  `💡 ${formatChangeSentence(incomeChangePercent.value, 'درآمدتان نسبت به ماه قبل رشد کرده است.', 'درآمدتان نسبت به ماه قبل کمتر شده است.', 'درآمدتان نسبت به ماه قبل ثابت مانده است.')}`,
  hasExpenseData.value ? `💡 بیشترین هزینه شما مربوط به ${safeMaxCategory.value.label ?? 'غذا'} است.` : '💡 با ثبت اولین هزینه، دسته‌های پرمصرف همین‌جا مشخص می‌شوند.',
  `💡 اگر با همین روند ادامه دهید تا پایان ماه حدود ${formatCompact(projectedSavings.value)} پس‌انداز خواهید داشت.`,
])

const dashboardCards = computed(() => [
  {
    label: 'مانده واقعی',
    value: balanceAfterCommitments.value,
    icon: '💵',
    hint: '‏بعد از اعتبار، اقساط و پرداخت ماهانهٔ بدهی',
    className: 'card-blue',
    details: balanceDeductionBreakdown.value.map((item) => ({ label: item.label, value: formatMoney(item.amount), actionId: item.creditMonth })),
  },
  { label: 'هزینه ماه', value: totalExpense.value, icon: '💸', hint: formatPercentHint(expenseChangePercent.value, 'ماه قبل'), className: 'card-violet' },
  { label: 'پرداخت اعتبار', value: creditExpense.value, icon: '💳', hint: 'بدهی تسویه‌نشده همه ماه‌ها', className: 'card-pink' },
  { label: 'هدف‌های مالی', value: totalGoalsSaved.value, icon: '🎯', hint: `${formatCompact(totalGoalsRemaining.value)} مانده`, className: 'card-violet' },
  { label: 'بدهی‌ها', value: totalDebtRemaining.value, icon: '📉', hint: nextDebtDue.value ? `سررسید ${toPersianNumber(nextDebtDue.value.dueDay ?? '')}` : debtFreedomDate.value, className: 'card-blue' },
  { label: 'سلامت مالی', value: financialHealthScore.value.totalScore, suffix: '/۱۰۰', icon: '🫀', hint: getFinancialHealthLevelLabel(financialHealthLevel.value), className: 'card-pink' },
  ...(incomeVolatilityPercent.value >= 35 ? [{ label: 'درآمد نامنظم', value: recommendedBudgetBase.value, icon: '〽️', hint: `${toPersianNumber(incomeVolatilityPercent.value)}٪ نوسان`, className: 'card-cyan' }] : []),
])

const widgets = computed(() => [
  { label: 'امروز', value: today.value, icon: '📅' },
  { label: 'خرج امروز', value: formatMoney(todayExpense.value), icon: '💸' },
  { label: 'درآمد امروز', value: formatMoney(todayIncome.value), icon: '💰' },
  { label: 'اعتبار مانده', value: formatMoney(creditRemaining.value), icon: '💳' },
  { label: 'قسط ماه', value: formatMoney(monthlyInstallmentDue.value), icon: '🧾' },
  { label: 'سررسید نزدیک', value: toPersianNumber(dueRecurringItems.value.length + overdueRecurringItems.value.length + upcomingRecurringItems.value.length), icon: '⏱' },
])

const statsItems = computed(() => [
  { label: 'درآمد هفته', value: formatMoney(weeklyIncome.value) },
  { label: 'هزینه هفته', value: formatMoney(weeklyExpense.value) },
  { label: 'مانده هفته', value: formatMoney(weeklyBalance.value) },
  { label: 'خرج اعتباری هفته', value: formatMoney(weeklyCreditExpense.value) },
  { label: 'بدهی اعتبار باز', value: formatMoney(creditExpense.value) },
  { label: 'اعتبار باقی‌مانده', value: formatMoney(creditRemaining.value) },
  { label: 'پول کل قبل اعتبار', value: formatMoney(cashBeforeCreditPayment.value) },
  { label: 'مانده بعد اعتبار', value: formatMoney(balanceAfterCreditPayment.value) },
  { label: 'قسط‌های این ماه', value: formatMoney(monthlyInstallmentDue.value) },
  { label: 'قسط عقب‌افتاده', value: toPersianNumber(overdueInstallments.value.length) },
  { label: 'مانده بعد تعهدات', value: formatMoney(balanceAfterCommitments.value) },
  { label: 'خرج ضروری', value: formatMoney(essentialExpense.value) },
  { label: 'خرج غیرضروری', value: formatMoney(nonEssentialExpense.value) },
  { label: 'پول قرض‌داده‌شده', value: formatMoney(loanedExpense.value) },
  { label: 'تراکنش‌های هفته', value: toPersianNumber(currentWeekTransactions.value.length) },
  { label: 'بیشترین هزینه', value: `${highestExpense.value.title} · ${formatMoney(highestExpense.value.amount)}` },
  { label: 'کمترین هزینه', value: `${lowestExpense.value.title} · ${formatMoney(lowestExpense.value.amount)}` },
  { label: 'بیشترین دسته خرج', value: hasExpenseData.value ? `${safeMaxCategory.value.icon} ${safeMaxCategory.value.label}` : 'بدون داده' },
  { label: 'میانگین خرج روزانه', value: formatMoney(averageDailyExpense.value) },
  { label: 'درصد پس انداز', value: `${toPersianNumber(savingsPercent.value)}٪` },
  { label: 'تعداد تراکنش‌ها', value: toPersianNumber(currentMonthTransactions.value.length) },
  { label: 'بودجه کل ماه', value: formatMoney(totalBudget.value) },
  { label: 'پیش‌بینی پس‌انداز', value: formatCompact(projectedSavings.value) },
])

function getCategory(key?: CategoryKey) {
  return categories.value.find((category) => category.key === key) ?? categories.value.find((category) => category.key === 'other') ?? defaultCategories[defaultCategories.length - 1]
}

function getTag(key: string) {
  return tags.value.find((tag) => tag.key === key)
}

function normalizeDigits(value: string | number) {
  return String(value)
    .replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
}

function normalizeJalaliDate(value: string) {
  const parts = normalizeDigits(value.trim()).replace(/-/g, '/').split('/')
  if (parts.length !== 3) return normalizeDigits(value.trim()).replace(/-/g, '/')

  const [year, month, day] = parts.map((part) => part.trim())
  if (!year || !month || !day) return normalizeDigits(value.trim()).replace(/-/g, '/')

  return `${year}/${month.padStart(2, '0')}/${day.padStart(2, '0')}`
}

function getJalaliInputDay(value: string) {
  return Number(normalizeJalaliDate(value).split('/')[2] ?? 0)
}

function getTrendDays() {
  return [...new Set([1, 5, 10, 15, 20, 25, currentMonthLength.value].filter((day) => day <= currentMonthLength.value))].sort((a, b) => a - b)
}

function getPreviousMonthPrefix(date: ReturnType<typeof toJalali>) {
  const month = date.month === 1 ? 12 : date.month - 1
  const year = date.month === 1 ? date.year - 1 : date.year

  return `${year}/${String(month).padStart(2, '0')}/`
}

function addJalaliMonths(date: ReturnType<typeof toJalali>, count: number) {
  const monthIndex = date.month - 1 + count
  const year = date.year + Math.floor(monthIndex / 12)
  const month = ((monthIndex % 12) + 12) % 12 + 1
  const day = Math.min(date.day, getJalaliMonthLength(year, month))

  return { year, month, day }
}

function getInstallmentDueDate(plan: InstallmentPlan, index: number) {
  const start = parseJalaliInput(plan.startDate) ?? currentJalaliDate
  const dueMonth = addJalaliMonths(start, index)
  const day = Math.min(Math.max(1, plan.dueDay), getJalaliMonthLength(dueMonth.year, dueMonth.month))

  return formatJalaliInputDate({ ...dueMonth, day })
}

function getInstallmentPaymentIndex(transaction: Transaction, plan: InstallmentPlan) {
  if (transaction.installmentIndex !== undefined) return transaction.installmentIndex
  return Array.from({ length: plan.totalCount }, (_, index) => index)
    .find((index) => getInstallmentDueDate(plan, index) === transaction.sourceDate) ?? -1
}

function reopenInstallmentPayment(transaction: Transaction) {
  if (transaction.sourceType !== 'installment') return
  const remainingTransactions = transactions.value.filter((item) => item.id !== transaction.id)
  installments.value = installments.value.map((plan) => {
    if (String(plan.id) !== transaction.sourceId) return plan
    const index = getInstallmentPaymentIndex(transaction, plan)
    if (index < 0 || remainingTransactions.some((item) =>
      item.type === 'expense' && item.sourceType === 'installment' && item.sourceId === String(plan.id)
        && getInstallmentPaymentIndex(item, plan) === index)) return plan
    return { ...plan, ...setInstallmentPaid(plan, index, false) }
  })
}

function getInstallmentStatus(plan: InstallmentPlan) {
  const nextIndex = getNextUnpaidInstallmentIndex(plan)
  if (nextIndex < 0) return 'completed'

  const dueDate = getInstallmentDueDate(plan, nextIndex)
  const upcomingLimit = formatJalaliInputDate(addJalaliDays(currentJalaliDate, 7))

  if (dueDate < todayKey.value) return 'overdue'
  if (dueDate <= upcomingLimit) return 'upcoming'

  return 'active'
}

function getInstallmentStatusLabel(status: string) {
  if (status === 'completed') return 'تکمیل‌شده'
  if (status === 'scheduled') return '‏پرداخت برای آینده ثبت شده'
  if (status === 'overdue') return 'عقب‌افتاده'
  if (status === 'upcoming') return 'سررسید نزدیک'

  return 'فعال'
}

function getCurrentWeekRange(date: ReturnType<typeof toJalali>) {
  const gregorian = toGregorian(date.year, date.month, date.day)
  const weekday = new Date(`${gregorian}T00:00:00`).getDay()
  const daysFromSaturday = (weekday + 1) % 7
  const start = addJalaliDays(date, -daysFromSaturday)

  return {
    start,
    end: addJalaliDays(start, 6),
  }
}

function getWeekdayLabel(date: ReturnType<typeof toJalali>) {
  const labels = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه']
  const gregorian = toGregorian(date.year, date.month, date.day)

  return labels[new Date(`${gregorian}T00:00:00`).getDay()]
}

function getJalaliMonthPrefix(date: ReturnType<typeof toJalali>) {
  return `${date.year}/${String(date.month).padStart(2, '0')}/`
}

function getCurrentJalaliDate() {
  return toJalali(new Date())
}

function formatJalaliInputDate(date: ReturnType<typeof toJalali>) {
  return `${date.year}/${String(date.month).padStart(2, '0')}/${String(date.day).padStart(2, '0')}`
}

function formatDisplayJalaliDate(date: ReturnType<typeof toJalali>) {
  return formatJalaliInputDate(date).replace(/\d/g, (digit) => '۰۱۲۳۴۵۶۷۸۹'[Number(digit)])
}

function jalaliInputToIso(value: string) {
  const parsed = parseJalaliInput(value)

  return parsed ? toGregorian(parsed.year, parsed.month, parsed.day) : null
}

function isoToJalaliInput(value: string) {
  return formatJalaliInputDate(toJalali(value))
}

function toPersianNumber(value: number | string) {
  return new Intl.NumberFormat('fa-IR', { useGrouping: false }).format(Number(String(value).replace(/\D/g, '') || value))
}

function readTomanAmount(value: number | string): number | null {
  const text = normalizeDigits(value).trim()
  if (!text) return 0
  if (!/^[\d,٬، \u00a0\u202f]+$/.test(text)) return null
  const digits = text.replace(/\D/g, '')
  if (!digits) return null
  const amount = Number(digits)
  return Number.isSafeInteger(amount) ? amount : null
}

function parseMoneyInput(value: number | string) {
  return readTomanAmount(value) ?? 0
}

function formatMoneyInput(value: number | string) {
  const amount = parseMoneyInput(value)
  return amount ? moneyInputFormatter.format(amount) : ''
}

function formatMoneyWords(value: number | string) {
  const amount = parseMoneyInput(value)
  if (!amount) return ''

  return `${numberToPersianWords(amount)} تومان`
}

function numberToPersianWords(value: number) {
  const amount = Math.trunc(Math.abs(value))
  if (!amount) return 'صفر'
  if (!Number.isSafeInteger(amount)) return new Intl.NumberFormat('fa-IR').format(amount)

  const parts: string[] = []
  let remaining = amount
  let scaleIndex = 0

  while (remaining > 0 && scaleIndex < persianScales.length) {
    const chunk = remaining % 1000
    if (chunk) {
      parts.unshift([chunkToPersianWords(chunk), persianScales[scaleIndex]].filter(Boolean).join(' '))
    }

    remaining = Math.floor(remaining / 1000)
    scaleIndex += 1
  }

  if (remaining > 0) parts.unshift(new Intl.NumberFormat('fa-IR').format(remaining))

  return parts.join(' و ')
}

function chunkToPersianWords(value: number) {
  const parts: string[] = []
  const hundreds = Math.floor(value / 100)
  const remainder = value % 100

  if (hundreds) parts.push(persianHundreds[hundreds])
  if (remainder >= 10 && remainder < 20) {
    parts.push(persianTeens[remainder - 10])
  } else {
    const tens = Math.floor(remainder / 10)
    const ones = remainder % 10
    if (tens) parts.push(persianTens[tens])
    if (ones) parts.push(persianOnes[ones])
  }

  return parts.join(' و ')
}

function updateMoneyInput(target: { amount?: number; budget?: number }, key: 'amount' | 'budget', event: Event) {
  const input = event.target as HTMLInputElement
  const amount = readTomanAmount(input.value)
  if (amount === null) {
    input.value = formatMoneyInput(target[key] ?? 0)
    pushToast('‏مبلغ را به‌صورت عدد صحیح تومان وارد کنید')
    return
  }
  target[key] = amount
  input.value = formatMoneyInput(amount)
}

function updateCreditLimit(event: Event) {
  const input = event.target as HTMLInputElement
  const amount = readTomanAmount(input.value)
  if (amount === null) {
    input.value = formatMoneyInput(creditLimit.value)
    pushToast('‏مبلغ اعتبار نامعتبر است')
    return
  }
  creditLimit.value = amount
  input.value = formatMoneyInput(amount)
}

async function importStatementEntries(entries: Array<StatementEntry & { category?: string }>) {
  if (deviceReadBlocked.value || deviceLoading || deviceStorageError.value || backupImportBusy.value) return 0
  const keys = new Set(transactions.value.filter((item) => item.sourceType !== 'credit-payment')
    .map((item) => statementEntryKey({ ...item, date: normalizeJalaliDate(item.date) })))
  const ids = new Set(transactions.value.map((item) => item.id))
  let id = Date.now()
  const added: Transaction[] = []
  for (const entry of entries) {
    const key = statementEntryKey(entry)
    if (keys.has(key)) continue
    keys.add(key)
    while (ids.has(id)) id += 1
    ids.add(id)
    const category = categories.value.some((item) => item.key === entry.category) ? entry.category : 'other'
    added.push({ date: entry.date, title: entry.title, amount: entry.amount, type: entry.type,
      id, category: entry.type === 'expense' ? category : undefined,
      paymentMethod: entry.type === 'expense' ? 'cash' : undefined, sourceType: 'manual' })
  }
  if (!added.length) return 0
  try {
    await commitBackupRecord({ ...JSON.parse(buildBackupJson()), transactions: [...added, ...transactions.value] })
    scheduleCloudAutoSync()
    return added.length
  } catch {
    pushToast('‏ورود گردش حساب ذخیره نشد.')
    return 0
  }
}

function nextTransactionId() {
  const existingIds = new Set(transactions.value.map((item) => item.id))
  let id = Date.now()
  while (existingIds.has(id)) id += 1
  return id
}

function recordCreditPayment(month: string, rawAmount: string) {
  if (deviceReadBlocked.value || !canEditPrivateAmount()) return false
  const creditMonth = creditMonths.value.find((item) => item.month === month)
  const amount = parseMoneyInput(rawAmount)
  if (!amount || !creditMonth || amount > creditMonth.remaining) {
    pushToast('‏مبلغ باید مثبت و حداکثر برابر ماندهٔ همان ماه باشد')
    return false
  }

  transactions.value = [{
    id: nextTransactionId(),
    type: 'expense',
    title: `تسویه اعتبار ${month}`,
    amount,
    date: todayKey.value,
    category: 'other',
    description: `تسویه بدهی اعتبار ${month}`,
    paymentMethod: 'cash',
    isEssential: true,
    isLoan: false,
    sourceType: 'credit-payment',
    sourceId: month,
    sourceDate: todayKey.value,
  }, ...transactions.value]
  pushToast('‏تسویهٔ اعتبار ثبت شد', true)
  return true
}

function ignoreCreditDebt(row: { month: string; remaining: number }) {
  const month = row.month
  const message = `‏ماندهٔ ${privateFormatter(formatMoney)(row.remaining)} اعتبار ${month} از بدهی باز نادیده گرفته شود؟ تراکنش‌ها و آمار هزینه تغییر نمی‌کنند و این اصلاح قابل بازگردانی است.`
  confirmDialog.executeWithConfirm(() => {
    creditAdjustments.value = { ...creditAdjustments.value, [row.month]: (creditAdjustments.value[row.month] ?? 0) + row.remaining }
    pushToast('ماندهٔ اعتبار از بدهی باز کنار گذاشته شد', true)
  }, {
    title: '‏نادیده گرفتن بدهی اعتبار',
    message,
    confirmText: '‏نادیده گرفتن',
    cancelText: '‏انصراف',
    tone: 'warning',
  })
}

function ignoreCreditMonth(month: string) {
  const row = creditMonths.value.find((item) => item.month === month)
  if (!row?.remaining) return
  ignoreCreditDebt(row)
}

function restoreIgnoredCredit(month: string) {
  if (!creditAdjustments.value[month]) return
  const next = { ...creditAdjustments.value }
  delete next[month]
  creditAdjustments.value = next
  pushToast('اصلاح دستی اعتبار بازگردانده شد', true)
}

function applyTheme(mode = themeMode.value) {
  if (typeof document === 'undefined') return

  document.body.classList.toggle('budgetyar-light', mode === 'light')
  document.body.classList.toggle('budgetyar-dark', mode === 'dark')
  document.body.classList.toggle('budgetyar-forest', mode === 'forest')
}

function setThemeMode(mode: ThemeMode) {
  themeMode.value = mode
  applyTheme(mode)
}

function formatMoney(value: number) {
  return `${new Intl.NumberFormat('fa-IR').format(value)} تومان`
}

function formatCompact(value: number) {
  const absValue = Math.abs(value)
  const formatter = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 1 })

  if (absValue >= 1000000) return `${formatter.format(value / 1000000)} میلیون تومان`
  if (absValue >= 1000) return `${formatter.format(value / 1000)} هزار تومان`
  return formatMoney(value)
}

function progressPercent(spent: number, budget: number) {
  return Math.min(100, Math.round((spent / Math.max(budget, 1)) * 100))
}

function getChangePercent(current: number, previous: number) {
  if (!previous) return current ? 100 : 0

  return Math.round(((current - previous) / previous) * 100)
}

function formatPercentHint(percent: number, baseline: string) {
  if (percent > 0) return `${toPersianNumber(percent)}٪ بیشتر از ${baseline}`
  if (percent < 0) return `${toPersianNumber(Math.abs(percent))}٪ کمتر از ${baseline}`

  return `بدون تغییر نسبت به ${baseline}`
}

function formatChangeSentence(percent: number, increaseText: string, decreaseText: string, neutralText: string) {
  if (percent > 0) return `${toPersianNumber(percent)}٪ ${increaseText}`
  if (percent < 0) return `${toPersianNumber(Math.abs(percent))}٪ ${decreaseText}`

  return neutralText
}

function selectSection(item: string) {
  activeSection.value = item
  isMobileMenuOpen.value = false

  if (item === 'درآمدها') selectedType.value = 'درآمد'
  if (item === 'هزینه‌ها') selectedType.value = 'هزینه'
  if (item === 'داشبورد') selectedType.value = 'همه'
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

function openModal(type: TransactionType) {
  if (deviceReadBlocked.value) return
  formType.value = type
  editingId.value = null
  Object.assign(form, {
    amount: 0,
    title: '',
    date: todayKey.value,
    category: categories.value[0]?.key ?? 'other',
    subCategories: [],
    description: '',
    paymentMethod: 'cash',
    isEssential: true,
    isLoan: false,
    loanPerson: '',
  })
  isModalOpen.value = true
}

function openSharedReceipt(text: string) {
  if (!text.trim() || deviceReadBlocked.value || isModalOpen.value || confirmDialog.isOpen.value) return false
  isMobileMenuOpen.value = false
  openModal('expense')
  Object.assign(form, draftSharedReceipt(text))
  return true
}

function editTransaction(item: Transaction) {
  formType.value = item.type
  editingId.value = item.id
  const primaryCat = item.category ?? 'food'
  const subCats = item.tags ?? []
  Object.assign(form, {
    amount: item.amount,
    title: item.title,
    date: item.date,
    category: primaryCat,
    subCategories: subCats,
    description: item.description ?? '',
    paymentMethod: item.paymentMethod ?? 'cash',
    isEssential: item.isEssential ?? true,
    isLoan: item.isLoan ?? false,
    loanPerson: item.loanPerson ?? '',
  })
  isModalOpen.value = true
}

function saveTransaction() {
  if (deviceReadBlocked.value || !isModalOpen.value || !form.title.trim()) return
  const amount = Number(form.amount)
  const date = normalizeJalaliDate(form.date)
  if (!Number.isSafeInteger(amount) || amount <= 0 || !parseJalaliInput(date)) {
    pushToast('‏تاریخ معتبر و مبلغ صحیح و مثبت وارد کنید')
    return
  }
  if (formType.value === 'expense' && form.isLoan && !form.loanPerson.trim()) {
    pushToast('نام شخص را وارد کنید')
    return
  }

  const categoryResolution = formType.value === 'expense'
    ? resolveTransactionCategories(form.category)
    : { category: undefined, categories: undefined }

  let payload: Transaction = {
    id: editingId.value ?? nextTransactionId(),
    type: formType.value,
    title: form.title,
    amount,
    date,
    category: categoryResolution.category,
    categories: categoryResolution.categories,
    tags: formType.value === 'expense' ? [...new Set(form.subCategories.filter((key) => getTag(key)))] : undefined,
    description: form.description,
    paymentMethod: formType.value === 'expense' ? form.paymentMethod : undefined,
    isEssential: formType.value === 'expense' ? form.isEssential : undefined,
    isLoan: formType.value === 'expense' ? form.isLoan : undefined,
    loanPerson: formType.value === 'expense' && form.isLoan ? form.loanPerson.trim() : undefined,
  }

  if (editingId.value) {
    const previous = transactions.value.find((item) => item.id === editingId.value)
    if (!previous) return
    const historyBefore = previous.amount !== payload.amount ? localHistorySnapshot() : ''
    if (payload.type === 'expense' && previous.type === 'expense' && previous.category && previous.category !== payload.category) {
      payload.categoryCorrection = true
    } else {
      payload.categoryCorrection = previous.categoryCorrection
      payload.autoCategorized = previous.autoCategorized
      payload.categorizationRuleId = previous.categorizationRuleId
    }
    payload.merchantName = previous.merchantName
    if (previous?.bankNotificationId || previous?.sourceType === 'bank-notification') {
      payload.bankNotificationId = previous.bankNotificationId ?? previous.sourceId
      if (previous.sourceType === 'bank-notification') {
        payload = { ...payload, sourceType: previous.sourceType, sourceId: previous.sourceId, sourceDate: previous.sourceDate }
      }
    }
    if (previous?.sourceType === 'recurring') {
      const recurring = recurringItems.value.find((item) => item.id === previous.sourceId)
      if (payload.type !== previous.type || payload.date > todayKey.value || (recurring && payload.type !== recurring.type)) {
        pushToast('‏نوع پرداخت دوره‌ای یا تاریخ آن نامعتبر است')
        return
      }
      payload = { ...payload, sourceType: previous.sourceType, sourceId: previous.sourceId, sourceDate: previous.sourceDate }
    }
    if (previous?.sourceType === 'manual' && previous.sourceId) {
      const debt = debts.value.find((item) => item.id === previous.sourceId)
      const difference = payload.amount - previous.amount
      if (payload.type !== 'expense' || payload.paymentMethod !== 'cash' || payload.date > todayKey.value
        || (debt && (difference > debt.remainingAmount || debt.remainingAmount - difference > debt.principalAmount))) {
        pushToast('‏مبلغ، تاریخ یا روش پرداخت بدهی نامعتبر است')
        return
      }
      if (debt && difference) updateDebt(debt.id, { remainingAmount: debt.remainingAmount - difference })
      payload = { ...payload, sourceType: previous.sourceType, sourceId: previous.sourceId, sourceDate: payload.date }
    }
    if (previous?.sourceType === 'installment' && payload.type === 'expense' && payload.date > todayKey.value) {
      pushToast('تاریخ پرداخت قسط نمی‌تواند در آینده باشد')
      return
    }
    if (previous?.sourceType === 'credit-payment') {
      if (payload.type !== 'expense' || payload.paymentMethod !== 'cash' || payload.date > todayKey.value) {
        pushToast('تسویه اعتبار باید پرداخت نقدی با تاریخ غیرآینده باشد')
        return
      }
      const originalLedger = creditLedger.value
      payload = { ...payload, sourceType: previous.sourceType, sourceId: previous.sourceId, sourceDate: payload.date }
      const revised = [...postedTransactions.value.filter((item) => item.id !== previous.id), payload]
      const revisedLedger = getCreditLedger(revised)
      const oldUnapplied = new Map(originalLedger.unapplied.map(({ payment, amount }) => [payment.id, amount]))
      const oldIgnored = applyCreditAdjustments(originalLedger.months, creditAdjustments.value)
      const newIgnored = applyCreditAdjustments(revisedLedger.months, creditAdjustments.value)
      if (revisedLedger.unapplied.some(({ payment, amount }) => amount > (oldUnapplied.get(payment.id) ?? 0))
        || oldIgnored.some((row) => row.ignored > (newIgnored.find((next) => next.month === row.month)?.ignored ?? 0))) {
        pushToast('‏مبلغ یا تاریخ تسویه با ماندهٔ قابل پرداخت اعتبار سازگار نیست')
        return
      }
    }
    if (previous?.sourceType === 'installment') {
      if (payload.type === 'expense') {
        payload = { ...payload, sourceType: previous.sourceType, sourceId: previous.sourceId, sourceDate: previous.sourceDate, installmentIndex: previous.installmentIndex }
      } else {
        reopenInstallmentPayment(previous)
      }
    }
    transactions.value = transactions.value.map((item) => (item.id === editingId.value ? payload : item))
    if (historyBefore) recordLocalHistory('amount-edit', previous.title, historyBefore)
    pushToast('ویرایش شد ✨', true)
  } else {
    transactions.value = [payload, ...transactions.value]
    pushToast('ثبت شد ✅', true)
  }

  isModalOpen.value = false
}

function removeTransaction(id: number) {
  const transaction = transactions.value.find((item) => item.id === id)
  if (!transaction) return
  const accountId = cloudAccountId
  confirmDialog.executeWithConfirm(() => {
    if (deviceReadBlocked.value || accountId !== cloudAccountId || !transactions.value.includes(transaction)) return
    const historyBefore = localHistorySnapshot()
    const debt = transaction.sourceType === 'manual'
      ? debts.value.find((item) => item.id === transaction.sourceId)
      : undefined
    if (debt) {
      const remaining = debt.remainingAmount + transaction.amount
      if (remaining > debt.principalAmount || !Number.isSafeInteger(remaining)) {
        pushToast('‏بازگردانی پرداخت با ماندهٔ فعلی بدهی سازگار نیست')
        return
      }
      updateDebt(debt.id, { remainingAmount: remaining })
    }
    reopenInstallmentPayment(transaction)
    transactions.value = transactions.value.filter((item) => item.id !== id)
    if (transaction.sourceType === 'recurring' && transaction.sourceId) {
      const recurring = recurringItems.value.find((item) => item.id === transaction.sourceId)
      if (recurring && recurring.lastAppliedDate === transaction.sourceDate) {
        updateRecurringItem(recurring.id, { lastAppliedDate: undefined })
      }
    }
    recordLocalHistory('delete', transaction.title, historyBefore)
    pushToast('حذف شد 🗑️', true)
  }, {
    title: '‏حذف تراکنش',
    message: `‏آیا از حذف تراکنش «${transaction.title}» مطمئن هستید؟ این عملیات قابل بازگشت نیست.`,
    confirmText: '‏حذف تراکنش',
    cancelText: '‏انصراف',
    tone: 'danger',
    icon: 'trash',
  })
}

async function refreshBankNotifications(showToast = false) {
  if (!isAndroidNative.value) return

  isNotificationsLoading.value = true
  try {
    const [status, apps, suggestions] = await Promise.all([
      BankNotifications.getStatus(),
      BankNotifications.getSelectableApps(),
      BankNotifications.getSuggestions(),
    ])

    Object.assign(bankNotificationStatus, status)
    bankApps.value = apps.apps
    bankSuggestions.value = suggestions.suggestions.filter((item) => !hasBankSuggestion(item.id)).map((suggestion) => ({
      ...suggestion,
      amount: getBankSuggestionAmount(suggestion),
    }))
    selectedBankPackage.value = status.selectedPackage
    if (showToast) pushToast('اعلان‌ها به‌روزرسانی شد')
  } catch {
    pushToast('خواندن اعلان‌ها در این نسخه در دسترس نیست')
  } finally {
    isNotificationsLoading.value = false
  }
}

async function openNotificationAccessSettings() {
  if (!isAndroidNative.value) return

  await BankNotifications.openNotificationSettings()
  window.setTimeout(() => refreshBankNotifications(), 900)
}

async function updateSelectedBankPackage(event: Event) {
  const packageName = (event.target as HTMLSelectElement).value
  selectedBankPackage.value = packageName

  if (!isAndroidNative.value) return

  try {
    await BankNotifications.setSelectedPackage({ packageName })
    await refreshBankNotifications()
    pushToast(packageName ? 'اپ منبع انتخاب شد' : 'انتخاب اپ پاک شد')
  } catch {
    pushToast('انتخاب اپ ذخیره نشد')
  }
}

type BankMatch = { kind: 'transaction' | 'installment'; id: number; title: string; date: string; index?: number }

function bankSuggestionDate(suggestion: BankNotificationSuggestion) {
  return suggestion.postTime ? formatJalaliInputDate(toJalali(new Date(suggestion.postTime))) : todayKey.value
}

function hasBankSuggestion(id: string) {
  return transactions.value.some((item) => item.bankNotificationId === id
    || (item.sourceType === 'bank-notification' && item.sourceId === id))
}

function getBankSuggestionMatches(suggestion: BankNotificationSuggestion): BankMatch[] {
  const date = bankSuggestionDate(suggestion)
  const amount = getBankSuggestionAmount(suggestion)
  const manual: BankMatch[] = transactions.value
    .filter((item) => item.type === 'expense' && (!item.sourceType || item.sourceType === 'manual')
      && !item.sourceId && !item.isLoan && !item.bankNotificationId && item.amount === amount
      && normalizeJalaliDate(item.date) === date && item.paymentMethod !== 'credit')
    .map((item) => ({ kind: 'transaction', id: item.id, title: item.title, date: item.date }))
  return [...manual, ...installments.value.flatMap((plan): BankMatch[] => {
    const index = getNextUnpaidInstallmentIndex(plan)
    if (index < 0 || plan.amount !== amount || date > todayKey.value) return []
    const due = getInstallmentDueDate(plan, index)
    const day = parseJalaliInput(due)
    if (!day || date < formatJalaliInputDate(addJalaliDays(day, -3))
      || date > formatJalaliInputDate(addJalaliDays(day, 3))) return []
    return [{ kind: 'installment', id: plan.id, title: plan.title, date: due, index }]
  })]
}

async function acceptBankSuggestion(suggestion: BankNotificationSuggestion, selection?: BankMatch) {
  if (deviceReadBlocked.value || hasBankSuggestion(suggestion.id)) return
  const accountId = cloudAccountId
  if (selection || getBankSuggestionMatches(suggestion).length) {
    const ok = await confirmDialog.askConfirm({
      title: selection ? '‏تأیید تطبیق پرداخت' : '‏ثبت هزینهٔ جداگانه',
      message: selection ? `‏این اعلان به «${selection.title}» متصل شود؟`
        : '‏برای این اعلان مورد مشابهی پیدا شده است. هزینهٔ جداگانه ثبت شود؟',
      confirmText: selection ? '‏تطبیق پرداخت' : '‏ثبت جداگانه',
    })
    if (!ok || accountId !== cloudAccountId || deviceReadBlocked.value || hasBankSuggestion(suggestion.id)
      || !bankSuggestions.value.some((item) => item.id === suggestion.id)) return
  }

  const match = selection && getBankSuggestionMatches(suggestion)
    .find((item) => item.kind === selection.kind && item.id === selection.id && item.index === selection.index && item.date === selection.date)
  if (selection && !match) {
    pushToast('‏مورد انتخاب‌شده تغییر کرده است')
    return
  }

  const amount = getBankSuggestionAmount(suggestion)
  if (!Number.isSafeInteger(amount) || amount <= 0) return
  const date = bankSuggestionDate(suggestion)
  const description = `ثبت‌شده از اعلان ${suggestion.sourceApp}
${suggestion.rawText}`
  const previousTransactions = transactions.value
  const previousInstallments = installments.value
  if (match?.kind === 'transaction') {
    transactions.value = transactions.value.map((item) => item.id === match.id
      ? { ...item, bankNotificationId: suggestion.id, description: [item.description, description].filter(Boolean).join('\n') }
      : item)
  } else if (match?.kind === 'installment') {
    const plan = installments.value.find((item) => item.id === match.id)!
    if (!payInstallment(plan, { date, description, bankNotificationId: suggestion.id })) return
  } else {
    const category = categories.value.some((item) => item.key === suggestion.category)
      ? suggestion.category
      : categories.value.some((item) => item.key === 'shopping') ? 'shopping' : 'other'
    transactions.value = [{
      id: nextTransactionId(), type: 'expense', title: suggestion.title || '‏هزینهٔ بانکی', amount,
      date, category, description, paymentMethod: 'cash', isEssential: true, isLoan: false,
      sourceType: 'bank-notification', sourceId: suggestion.id, sourceDate: date,
      bankNotificationId: suggestion.id,
    }, ...transactions.value]
  }

  if (!persistDeviceSnapshot()) {
    transactions.value = previousTransactions
    installments.value = previousInstallments
    pushToast('‏پرداخت ذخیره نشد')
    return
  }
  bankSuggestions.value = bankSuggestions.value.filter((item) => item.id !== suggestion.id)
  await markBankSuggestion(suggestion.id, 'accepted')
  pushToast(match ? '‏پرداخت تطبیق داده شد' : '‏هزینه از اعلان ثبت شد', true)
}

async function dismissBankSuggestion(id: string) {
  bankSuggestions.value = bankSuggestions.value.filter((item) => item.id !== id)
  await markBankSuggestion(id, 'dismissed')
  pushToast('پیشنهاد رد شد')
}

async function markBankSuggestion(id: string, action: 'accepted' | 'dismissed') {
  if (!isAndroidNative.value) return

  try {
    await BankNotifications.markSuggestion({ id, action })
  } catch {
    await refreshBankNotifications()
  }
}

function formatSuggestionDate(postTime: number) {
  if (!postTime) return todayKey.value

  return formatDisplayJalaliDate(toJalali(new Date(postTime)))
}

function updateBudget(category: CategoryKey, event: Event) {
  if (deviceReadBlocked.value || !categories.value.some((item) => item.key === category)) return
  const input = event.target as HTMLInputElement
  const amount = readTomanAmount(input.value)
  if (amount === null) {
    input.value = formatMoneyInput(budgets.value.find((goal) => goal.category === category)?.budget ?? 0)
    pushToast('‏مبلغ بودجه نامعتبر است')
    return
  }
  budgets.value = budgets.value.some((goal) => goal.category === category)
    ? budgets.value.map((goal) => goal.category === category ? { ...goal, budget: amount } : goal)
    : [...budgets.value, { category, budget: amount }]
  input.value = formatMoneyInput(amount)
  pushToast('بودجه به‌روزرسانی شد ✨', true)
}

function resetBudgetAmounts() {
  if (!budgets.value.some((goal) => goal.budget > 0)) return

  return confirmDialog.executeWithConfirm(() => {
    budgets.value = budgets.value.map((goal) => ({ ...goal, budget: 0 }))
    pushToast('‏مبلغ همهٔ بودجه‌ها صفر شد.', true)
  }, {
    title: '‏صفرکردن مبلغ بودجه‌ها',
    message: '‏مبلغ همهٔ بودجه‌های تعریف‌شده صفر شود؟ دسته‌ها، تگ‌ها و تراکنش‌ها حفظ می‌شوند.',
    confirmText: '‏صفرکردن مبلغ‌ها',
    cancelText: '‏انصراف',
    tone: 'danger',
  })
}

function addCategory() {
  const label = categoryForm.label.trim()
  const icon = categoryForm.icon.trim() || '✨'

  if (!label) return

  const key = `custom-${Date.now()}`
  const colorPalette = ['#22d3ee', '#60a5fa', '#a78bfa', '#f472b6', '#34d399', '#2dd4bf', '#fb923c']
  const color = colorPalette[categories.value.length % colorPalette.length]

  categories.value = [...categories.value, { key, label, icon, color }]
  budgets.value = [...budgets.value, { category: key, budget: Math.max(0, Number(categoryForm.budget) || 0) }]
  Object.assign(categoryForm, { label: '', icon: '✨', budget: 1000000 })
  pushToast('دسته‌بندی اضافه شد ✅', true)
}

function addTag(label: string, icon = '🏷️'): string | null {
  const trimmed = label.trim()
  if (!trimmed) return null

  const existing = tags.value.find(
    (c) => c.label.trim().toLocaleLowerCase('fa') === trimmed.toLocaleLowerCase('fa'),
  )
  if (existing) {
    pushToast(`برچسب «${existing.label}» انتخاب شد`)
    return existing.key
  }

  const key = `tag-${crypto.randomUUID()}`
  const colorPalette = ['#22d3ee', '#60a5fa', '#a78bfa', '#f472b6', '#34d399', '#2dd4bf', '#fb923c']
  const color = colorPalette[tags.value.length % colorPalette.length]

  tags.value = [...tags.value, { key, label: trimmed, icon: icon.trim() || '🏷️', color }]
  pushToast(`برچسب «${trimmed}» اضافه شد ✅`, true)
  return key
}

function deleteTag(key: string) {
  const tag = getTag(key)
  if (!tag) return
  confirmDialog.executeWithConfirm(() => {
    tags.value = tags.value.filter((item) => item.key !== key)
    transactions.value = transactions.value.map((item) => item.tags?.includes(key)
      ? { ...item, tags: item.tags.filter((tagKey) => tagKey !== key) }
      : item)
    form.subCategories = form.subCategories.filter((tagKey) => tagKey !== key)
    pushToast('تگ حذف شد 🗑️', true)
  }, {
    title: '‏حذف تگ',
    message: `‏تگ «${tag.label}» از همهٔ هزینه‌ها حذف شود؟`,
    confirmText: '‏حذف تگ',
    cancelText: '‏انصراف',
    tone: 'danger',
    icon: 'trash',
  })
}

function renameCategory(key: CategoryKey, value: string) {
  const category = categories.value.find((item) => item.key === key)
  const label = value.trim()
  if (!category || !label) {
    pushToast('نام دسته را وارد کنید')
    return false
  }
  if (categories.value.some((item) => item.key !== key && item.label.trim().toLocaleLowerCase('fa') === label.toLocaleLowerCase('fa'))) {
    pushToast('دسته‌ای با این نام وجود دارد')
    return false
  }
  if (category.label === label) return true

  categories.value = categories.value.map((item) => item.key === key ? { ...item, label } : item)
  if (selectedCategory.value === category.label) selectedCategory.value = label
  pushToast('نام دسته و تراکنش‌های مرتبط به‌روزرسانی شد ✅', true)
  return true
}

function deleteCategory(key: CategoryKey) {
  if (key === 'other') {
    pushToast('دسته سایر قابل حذف نیست')
    return
  }

  const deleted = getCategory(key)
  confirmDialog.executeWithConfirm(() => {
    categories.value = categories.value.filter((category) => category.key !== key)
    budgets.value = budgets.value.filter((goal) => goal.category !== key)
    transactions.value = transactions.value.map((item) => {
      const needsPrimaryUpdate = item.category === key
      const hasInCategories = item.categories?.includes(key)
      if (!needsPrimaryUpdate && !hasInCategories) return item
      const newCategory = needsPrimaryUpdate ? 'other' : item.category
      const newCategories = item.categories
        ? Array.from(new Set(item.categories.map((c) => (c === key ? 'other' : c))))
        : undefined
      return { ...item, category: newCategory, categories: newCategories }
    })

    if (form.category === key) form.category = 'other'
    form.subCategories = form.subCategories.filter((c) => c !== key)
    if (selectedCategory.value === deleted.label) selectedCategory.value = 'همه'

    pushToast('دسته‌بندی حذف شد 🗑️', true)
  }, {
    title: '‏حذف دسته‌بندی',
    message: `‏دسته‌بندی «${deleted.label}» حذف شود؟ تراکنش‌های مرتبط به این دسته، به دسته «سایر» منتقل خواهند شد.`,
    confirmText: '‏حذف دسته‌بندی',
    cancelText: '‏انصراف',
    tone: 'danger',
    icon: 'trash',
  })
}

function resetInstallmentForm() {
  editingInstallmentId.value = null
  Object.assign(installmentForm, {
    title: '',
    amount: 0,
    category: 'other',
    startDate: todayKey.value,
    dueDay: currentJalaliDate.day,
    totalCount: 12,
    description: '',
    paymentMethod: 'cash',
  })
}

function addInstallmentPlan() {
  const title = installmentForm.title.trim()
  const amount = Math.max(0, Number(installmentForm.amount) || 0)
  const existingPlan = editingInstallmentId.value
    ? installments.value.find((item) => item.id === editingInstallmentId.value)
    : undefined
  const highestPaidIndex = existingPlan ? Math.max(-1, ...getPaidInstallmentIndexes(existingPlan)) : -1
  const totalCount = Math.max(1, highestPaidIndex + 1, Math.trunc(Number(installmentForm.totalCount) || 0))
  const dueDay = Math.min(31, Math.max(1, Math.trunc(Number(installmentForm.dueDay) || 1)))

  if (!title || !amount || !installmentForm.startDate) return
  if (!Number.isSafeInteger(amount) || !Number.isSafeInteger(totalCount)
    || !Number.isSafeInteger(amount * totalCount) || !parseJalaliInput(normalizeJalaliDate(installmentForm.startDate))) {
    pushToast('‏تاریخ، مبلغ یا تعداد اقساط نامعتبر است')
    return
  }

  const plan: InstallmentPlan = {
    id: Date.now(),
    title,
    amount,
    category: installmentForm.category,
    startDate: normalizeJalaliDate(installmentForm.startDate),
    dueDay,
    totalCount,
    paidCount: 0,
    description: installmentForm.description,
    paymentMethod: installmentForm.paymentMethod,
  }

  if (existingPlan) {
    const paidIndexes = getPaidInstallmentIndexes(existingPlan)
    transactions.value = transactions.value.map((item) => {
      if (item.sourceType !== 'installment' || item.sourceId !== String(existingPlan.id)) return item
      const index = getInstallmentPaymentIndex(item, existingPlan)
      return index < 0 ? item : { ...item, installmentIndex: index }
    })
    installments.value = installments.value.map((item) =>
      item.id === existingPlan.id ? { ...plan, id: existingPlan.id, paidCount: paidIndexes.length, paidIndexes } : item,
    )
    resetInstallmentForm()
    pushToast('قسط ویرایش شد ✅', true)
    return
  }

  installments.value = [plan, ...installments.value]
  resetInstallmentForm()
  pushToast('قسط اضافه شد ✅', true)
}

function editInstallmentPlan(plan: InstallmentPlan) {
  editingInstallmentId.value = plan.id
  Object.assign(installmentForm, {
    title: plan.title,
    amount: plan.amount,
    category: plan.category,
    startDate: plan.startDate,
    dueDay: plan.dueDay,
    totalCount: plan.totalCount,
    description: plan.description ?? '',
    paymentMethod: plan.paymentMethod,
  })
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

function cancelInstallmentEdit() {
  resetInstallmentForm()
}

function payInstallment(plan: InstallmentPlan, payment?: { date: string; description?: string; bankNotificationId?: string }) {
  const currentPlan = installments.value.find((item) => item.id === plan.id)
  if (!currentPlan || deviceReadBlocked.value) return false
  const index = getNextUnpaidInstallmentIndex(currentPlan)
  const date = payment?.date ?? todayKey.value
  if (index < 0 || index !== getNextUnpaidInstallmentIndex(plan) || !parseJalaliInput(date) || date > todayKey.value
    || currentPlan.amount !== plan.amount || !Number.isSafeInteger(currentPlan.amount) || currentPlan.amount <= 0
    || getInstallmentDueDate(currentPlan, index) !== getInstallmentDueDate(plan, index)) return false

  const dueDate = getInstallmentDueDate(currentPlan, index)
  const transaction: Transaction = {
    id: nextTransactionId(),
    type: 'expense',
    title: `قسط: ${currentPlan.title}`,
    amount: currentPlan.amount,
    date,
    category: currentPlan.category,
    description: [`سررسید قسط: ${dueDate}`, currentPlan.description, payment?.description].filter(Boolean).join('\n'),
    paymentMethod: payment?.bankNotificationId ? 'cash' : currentPlan.paymentMethod,
    bankNotificationId: payment?.bankNotificationId,
    isEssential: true,
    isLoan: false,
    sourceType: 'installment',
    sourceId: String(plan.id),
    sourceDate: dueDate,
    installmentIndex: index,
  }

  transactions.value = [transaction, ...transactions.value]
  installments.value = installments.value.map((item) =>
    item.id === plan.id ? { ...item, ...setInstallmentPaid(item, index, true) } : item,
  )
  if (!payment?.bankNotificationId) pushToast('قسط پرداخت و هزینه ثبت شد ✅', true)
  return true
}

function requestInstallmentPayment(plan: InstallmentPlan) {
  const index = getNextUnpaidInstallmentIndex(plan)
  if (index < 0 || !canEditPrivateAmount()) return
  const accountId = cloudAccountId
  confirmDialog.executeWithConfirm(() => {
    if (cloudAccountId === accountId) payInstallment(plan)
  }, {
    title: '‏ثبت پرداخت قسط',
    message: `‏پرداخت «${plan.title}» به مبلغ ${formatMoney(plan.amount)}، با تاریخ امروز ثبت شود؟`,
    confirmText: '‏ثبت پرداخت',
  })
}

function undoInstallmentPayment(planId: number, index: number) {
  const plan = installments.value.find((item) => item.id === planId)
  if (!plan || !getPaidInstallmentIndexes(plan).includes(index)) return

  const dueDate = getInstallmentDueDate(plan, index)
  const payment = transactions.value.find((item) =>
    item.type === 'expense' && item.sourceType === 'installment' && item.sourceId === String(planId)
      && getInstallmentPaymentIndex(item, plan) === index,
  )
  const hasUnmatchedPayment = transactions.value.some((item) =>
    item.type === 'expense' && item.sourceType === 'installment' && item.sourceId === String(planId)
      && getInstallmentPaymentIndex(item, plan) < 0,
  )
  if (!payment && hasUnmatchedPayment) {
    pushToast('تراکنش این قسط مشخص نیست؛ ابتدا آن را از فهرست تراکنش‌ها بررسی کنید')
    return
  }
  const message = payment
    ? `پرداخت قسط «${plan.title}» با سررسید ${dueDate} برگردانده شود؟ تراکنش پرداخت آن هم حذف می‌شود.`
    : `وضعیت پرداخت قسط «${plan.title}» با سررسید ${dueDate} برگردانده شود؟`

  confirmDialog.executeWithConfirm(() => {
    if (payment) {
      reopenInstallmentPayment(payment)
      transactions.value = transactions.value.filter((item) => item.id !== payment.id)
    } else {
      installments.value = installments.value.map((item) =>
        item.id === planId ? { ...item, ...setInstallmentPaid(item, index, false) } : item,
      )
    }
    pushToast('پرداخت قسط برگردانده شد', true)
  }, {
    title: '‏بازگردانی پرداخت قسط',
    message,
    confirmText: '‏بازگردانی وضعیت',
    cancelText: '‏انصراف',
    tone: 'warning',
  })
}

function removeInstallmentPlan(id: number) {
  const plan = installments.value.find((item) => item.id === id)
  const title = plan ? ` «${plan.title}»` : ''
  confirmDialog.executeWithConfirm(() => {
    const remaining = installmentBalances.value.get(String(id))
    if (remaining !== undefined) {
      debts.value = debts.value.map((debt) => debt.linkedInstallmentId === String(id)
        ? { ...debt, linkedInstallmentId: undefined, remainingAmount: remaining,
            principalAmount: Math.max(debt.principalAmount, remaining), updatedAt: todayKey.value }
        : debt)
    }
    installments.value = installments.value.filter((item) => item.id !== id)
    if (editingInstallmentId.value === id) resetInstallmentForm()
    pushToast('قسط حذف شد 🗑️', true)
  }, {
    title: '‏حذف طرح اقساطی',
    message: `‏طرح اقساطی${title} حذف شود؟ تراکنش‌های پرداخت قبلی این قسط باقی خواهند ماند.`,
    confirmText: '‏حذف قسط',
    cancelText: '‏انصراف',
    tone: 'danger',
    icon: 'trash',
  })
}

function getGoalSnapshot(goal: BudgetyarGoal) {
  return calculateGoalSnapshot(goal, goalTransactions.value, marketRates.value, todayKey.value)
}

function getGoalSummary(goal: BudgetyarGoal) {
  return getGoalSnapshot(goal)
}

function getGoalMarketPrice(goal: BudgetyarGoal) {
  return getGoalSnapshot(goal).currentMarketPrice
}

function getGoalSavedValue(goal: BudgetyarGoal) {
  const snapshot = getGoalSnapshot(goal)
  return goal.trackingMode === 'ASSET_HOLDING' ? snapshot.currentMarketValue ?? snapshot.currentQuantity : snapshot.netSavedAmount
}

function getGoalTargetValue(goal: BudgetyarGoal) {
  const snapshot = getGoalSnapshot(goal)
  return snapshot.currentRequiredAmount ?? goal.targetAmount
}

function buildGoalTransaction(goal: BudgetyarGoal, type: BudgetyarGoalTransaction['type'], amount: number, note?: string): BudgetyarGoalTransaction {
  const normalizedAmount = Math.max(0, amount)
  const marketPrice = getGoalMarketPrice(goal) ?? 0
  const isAssetMode = goal.trackingMode === 'ASSET_HOLDING'
  const quantity = isAssetMode ? normalizedAmount : 0

  return {
    id: `${goal.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    goalId: goal.id,
    type,
    baseAmount: isAssetMode ? Math.round(quantity * marketPrice) : normalizedAmount,
    quantity,
    unitPrice: marketPrice,
    fee: 0,
    currency: goal.baseCurrency ?? 'irr',
    assetCode: goal.assetCode || goal.unit,
    occurredAt: todayKey.value,
    note,
    idempotencyKey: `${goal.id}-${type}-${Date.now()}`,
    createdAt: todayKey.value,
  }
}

function refreshGoalState(id: string) {
  const goal = goals.value.find((item) => item.id === id)
  if (!goal) return

  const snapshot = getGoalSnapshot(goal)
  const nextGoal: BudgetyarGoal = {
    ...goal,
    targetAmount: goal.trackingMode === 'ASSET_FUNDING'
      ? (snapshot.currentRequiredAmount ?? goal.targetAmount)
      : goal.trackingMode === 'ASSET_HOLDING'
        ? (goal.targetQuantity ?? goal.targetAmount)
        : goal.targetAmount,
    savedAmount: goal.trackingMode === 'ASSET_HOLDING' ? snapshot.currentQuantity : snapshot.netSavedAmount,
    status: goal.isArchived ? 'archived' : snapshot.progressPercent >= 100 ? 'completed' : goal.status ?? 'active',
    updatedAt: todayKey.value,
  }

  goals.value = goals.value.map((item) => (item.id === id ? nextGoal : item))
}

function resetGoalForm() {
  editingGoalId.value = null
  Object.assign(goalForm, {
    title: '',
    targetAmount: 0,
    savedAmount: 0,
    unit: 'irr',
    trackingMode: 'FIXED_MONEY',
    baseCurrency: 'irr',
    targetQuantity: 0,
    assetCode: '',
    targetValuePolicy: 'NOMINAL',
    inflationRate: 0,
    priceSource: '',
    contributionFrequency: 'monthly',
    plannedContribution: 0,
    reminderPolicy: 'before-due',
    commitmentMode: 'NONE',
    coolingOffPeriod: 0,
    targetDate: '',
    categoryId: '',
    priority: 'medium',
    icon: '🎯',
    color: '#22d3ee',
    note: '',
  })
}

function addGoal() {
  const title = goalForm.title.trim()
  const targetAmount = Math.max(0, Number(goalForm.targetAmount) || 0)
  const targetQuantity = Math.max(0, Number(goalForm.targetQuantity) || 0)
  const savedAmount = Math.max(0, Number(goalForm.savedAmount) || 0)
  if (!title) return
  if (goalForm.trackingMode === 'FIXED_MONEY' && !targetAmount) return
  if (goalForm.trackingMode !== 'FIXED_MONEY' && !targetQuantity && !targetAmount) return

  const existing = editingGoalId.value ? goals.value.find((goal) => goal.id === editingGoalId.value) : undefined
  const baseGoal: BudgetyarGoal = {
    id: existing?.id ?? String(Date.now()),
    title,
    targetAmount,
    savedAmount,
    unit: goalForm.unit,
    trackingMode: goalForm.trackingMode,
    baseCurrency: goalForm.baseCurrency,
    targetQuantity: targetQuantity || undefined,
    assetCode: goalForm.assetCode.trim() || undefined,
    targetValuePolicy: goalForm.targetValuePolicy,
    inflationRate: Math.max(0, Number(goalForm.inflationRate) || 0),
    priceSource: goalForm.priceSource.trim() || undefined,
    contributionFrequency: goalForm.contributionFrequency,
    plannedContribution: Math.max(0, Number(goalForm.plannedContribution) || 0),
    reminderPolicy: goalForm.reminderPolicy,
    commitmentMode: goalForm.commitmentMode,
    coolingOffPeriod: Math.max(0, Math.trunc(Number(goalForm.coolingOffPeriod) || 0)),
    targetDate: goalForm.targetDate ? normalizeJalaliDate(goalForm.targetDate) : undefined,
    categoryId: goalForm.categoryId || undefined,
    priority: goalForm.priority,
    icon: goalForm.icon.trim() || '🎯',
    color: goalForm.color || '#22d3ee',
    note: goalForm.note.trim(),
    isArchived: existing?.isArchived ?? false,
    status: existing?.status ?? 'active',
    createdAt: existing?.createdAt ?? todayKey.value,
    updatedAt: todayKey.value,
  }
  const snapshot = calculateGoalSnapshot(baseGoal, goalTransactions.value, marketRates.value, todayKey.value)
  const goal: BudgetyarGoal = {
    ...baseGoal,
    targetAmount: baseGoal.trackingMode === 'ASSET_FUNDING'
      ? (snapshot.currentRequiredAmount ?? targetAmount)
      : baseGoal.trackingMode === 'ASSET_HOLDING'
        ? (targetQuantity || targetAmount)
        : targetAmount,
    savedAmount: baseGoal.trackingMode === 'ASSET_HOLDING' ? (targetQuantity || savedAmount) : savedAmount,
  }

  goals.value = existing ? goals.value.map((item) => (item.id === existing.id ? goal : item)) : [goal, ...goals.value]
  const previousSavedAmount = existing?.savedAmount ?? 0
  const delta = goal.savedAmount - previousSavedAmount
  if (!existing && savedAmount > 0) {
    goalTransactions.value = [buildGoalTransaction(goal, 'ADJUSTMENT', savedAmount, 'مقدار اولیه هدف'), ...goalTransactions.value]
  } else if (existing && delta !== 0) {
    const adjustmentType = goal.trackingMode === 'ASSET_HOLDING'
      ? (delta > 0 ? 'ASSET_PURCHASE' : 'ASSET_SALE')
      : (delta > 0 ? 'DEPOSIT' : 'WITHDRAWAL')
    goalTransactions.value = [buildGoalTransaction(goal, adjustmentType, Math.abs(delta), delta > 0 ? 'افزایش موجودی هدف' : 'کاهش موجودی هدف'), ...goalTransactions.value]
  }
  refreshGoalState(goal.id)
  resetGoalForm()
  pushToast(existing ? 'هدف ویرایش شد ✅' : 'هدف مالی اضافه شد ✅', true)
}

function editGoal(goal: BudgetyarGoal) {
  editingGoalId.value = goal.id
  Object.assign(goalForm, {
    title: goal.title,
    targetAmount: goal.targetAmount,
    savedAmount: goal.savedAmount,
    unit: goal.unit ?? 'irr',
    trackingMode: goal.trackingMode ?? 'FIXED_MONEY',
    baseCurrency: goal.baseCurrency ?? 'irr',
    targetQuantity: goal.targetQuantity ?? 0,
    assetCode: goal.assetCode ?? '',
    targetValuePolicy: goal.targetValuePolicy ?? 'NOMINAL',
    inflationRate: goal.inflationRate ?? 0,
    priceSource: goal.priceSource ?? '',
    contributionFrequency: goal.contributionFrequency ?? 'monthly',
    plannedContribution: goal.plannedContribution ?? 0,
    reminderPolicy: goal.reminderPolicy ?? 'before-due',
    commitmentMode: goal.commitmentMode ?? 'NONE',
    coolingOffPeriod: goal.coolingOffPeriod ?? 0,
    targetDate: goal.targetDate ?? '',
    categoryId: goal.categoryId ?? '',
    priority: goal.priority,
    icon: goal.icon ?? '🎯',
    color: goal.color ?? '#22d3ee',
    note: goal.note ?? '',
  })
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

function updateGoal(id: string, patch: Partial<BudgetyarGoal>) {
  goals.value = goals.value.map((goal) => (goal.id === id ? { ...goal, ...patch, updatedAt: todayKey.value } : goal))
}

function saveSubscription(title: string, endDate: string, id?: string): boolean {
  if (id && !subscriptions.value.some((item) => item.id === id)) return false
  const [item] = restoreSubscriptions([{ id: id ?? crypto.randomUUID(), title, endDate }])
  if (!item) {
    pushToast('‏نام و تاریخ پایان معتبر وارد کنید')
    return false
  }
  subscriptions.value = id
    ? subscriptions.value.map((entry) => entry.id === id ? item : entry)
    : [...subscriptions.value, item]
  pushToast('‏اشتراک ذخیره شد', true)
  return true
}

function deleteSubscription(id: string) {
  confirmDialog.executeWithConfirm(() => {
    subscriptions.value = subscriptions.value.filter((item) => item.id !== id)
    pushToast('‏اشتراک حذف شد', true)
  }, {
    title: '‏حذف اشتراک',
    message: '‏این اشتراک از فهرست حذف شود؟',
    confirmText: '‏حذف', cancelText: '‏انصراف', tone: 'danger', icon: 'trash',
  })
}

function deleteGoal(id: string) {
  const goal = goals.value.find((item) => item.id === id)
  const title = goal ? ` «${goal.title}»` : ''
  confirmDialog.executeWithConfirm(() => {
    goals.value = goals.value.filter((item) => item.id !== id)
    goalTransactions.value = goalTransactions.value.filter((transaction) => transaction.goalId !== id)
    if (editingGoalId.value === id) resetGoalForm()
    pushToast('هدف حذف شد 🗑️', true)
  }, {
    title: '‏حذف هدف پس‌انداز',
    message: `‏هدف مالی${title} حذف شود؟ تراکنش‌های پس‌انداز این هدف نیز پاک خواهند شد.`,
    confirmText: '‏حذف هدف',
    cancelText: '‏انصراف',
    tone: 'danger',
    icon: 'trash',
  })
}

function archiveGoal(id: string) {
  const goal = goals.value.find((item) => item.id === id)
  updateGoal(id, { isArchived: !goal?.isArchived })
  pushToast(goal?.isArchived ? 'هدف فعال شد' : 'هدف بایگانی شد', true)
}

function pauseGoal(id: string) {
  const goal = goals.value.find((item) => item.id === id)
  if (!goal || goal.isArchived || goal.status === 'completed') return
  updateGoal(id, { status: 'paused' })
  pushToast('هدف متوقف شد', true)
}

function resumeGoal(id: string) {
  const goal = goals.value.find((item) => item.id === id)
  if (!goal || goal.isArchived || goal.status !== 'paused') return
  updateGoal(id, { status: 'active' })
  pushToast('هدف ادامه پیدا کرد', true)
}

function addGoalContribution(goal: BudgetyarGoal, amount = 0) {
  const rawAmount = amount || Number(window.prompt('مبلغ واریز به هدف') || 0)
  const value = Math.max(0, rawAmount)
  if (!value) return

  goalTransactions.value = [buildGoalTransaction(goal, goal.trackingMode === 'ASSET_HOLDING' ? 'ASSET_PURCHASE' : 'DEPOSIT', value), ...goalTransactions.value]
  refreshGoalState(goal.id)
  pushToast('پس‌انداز هدف بیشتر شد ✅', true)
}

function withdrawFromGoal(goal: BudgetyarGoal, amount = 0) {
  const rawAmount = amount || Number(window.prompt('مبلغ برداشت از هدف') || 0)
  const value = Math.max(0, rawAmount)
  if (!value) return
  const snapshot = getGoalSnapshot(goal)
  const available = goal.trackingMode === 'ASSET_HOLDING' ? snapshot.currentQuantity : snapshot.netSavedAmount
  if (value > available) {
    pushToast('برداشت بیشتر از موجودی هدف ممکن نیست')
    return
  }

  goalTransactions.value = [buildGoalTransaction(goal, goal.trackingMode === 'ASSET_HOLDING' ? 'ASSET_SALE' : 'WITHDRAWAL', value), ...goalTransactions.value]
  refreshGoalState(goal.id)
  pushToast('برداشت از هدف ثبت شد', true)
}

function getGoalProgress(goal: BudgetyarGoal) {
  return getGoalSnapshot(goal).progressPercent
}

function getGoalUnitLabel(unit: GoalUnit = 'irr') {
  return unit === 'goldGram' ? 'گرم طلا' : unit === 'silverGram' ? 'گرم نقره' : unit === 'usd' ? 'دلار' : 'تومان'
}

function formatGoalAmountWords(value: number | string, unit: GoalUnit = 'irr') {
  const amount = parseMoneyInput(value)
  if (!amount) return ''

  return `${numberToPersianWords(amount)} ${getGoalUnitLabel(unit)}`
}

function getGoalTransactionTypeLabel(type: BudgetyarGoalTransaction['type']) {
  const labels: Record<BudgetyarGoalTransaction['type'], string> = {
    DEPOSIT: 'واریز',
    WITHDRAWAL: 'برداشت',
    TRANSFER_IN: 'انتقال به هدف',
    TRANSFER_OUT: 'انتقال از هدف',
    ADJUSTMENT: 'اصلاح موجودی',
    ASSET_PURCHASE: 'خرید دارایی',
    ASSET_SALE: 'فروش دارایی',
  }
  return labels[type] ?? type
}

function formatGoalAmount(amount: number, unit: GoalUnit = 'irr') {
  const formattedAmount = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 3 }).format(amount)
  return unit === 'irr' ? formatMoney(amount) : `${formattedAmount} ${getGoalUnitLabel(unit)}`
}

function formatGoalTrackedAmount(goal: BudgetyarGoal, amount: number, compact = false) {
  if (goal.trackingMode === 'ASSET_FUNDING') return compact ? formatCompact(amount) : formatMoney(amount)
  return formatGoalAmount(amount, goal.unit)
}

function getGoalEstimatedValue(goal: BudgetyarGoal, amount = goal.savedAmount) {
  const snapshot = getGoalSnapshot(goal)
  if (goal.trackingMode === 'ASSET_HOLDING') {
    if (snapshot.currentMarketPrice === null) return null
    const quantity = amount === goal.targetAmount ? (goal.targetQuantity ?? goal.targetAmount) : snapshot.currentQuantity
    return Math.round(quantity * snapshot.currentMarketPrice)
  }
  if (goal.trackingMode === 'ASSET_FUNDING') {
    if (amount === goal.targetAmount) return snapshot.currentRequiredAmount ?? null
    return snapshot.netSavedAmount
  }
  if (goal.unit === 'usd' && marketRates.value?.usd) return Math.round(amount * marketRates.value.usd)
  if (goal.unit === 'goldGram' && marketRates.value?.gold18) return Math.round(amount * marketRates.value.gold18)
  if (goal.unit === 'irr') return amount
  return null
}

function getGoalRemainingAmount(goal: BudgetyarGoal) {
  return getGoalSnapshot(goal).remainingAmount
}

function getGoalSuggestedMonthlySaving(goal: BudgetyarGoal) {
  return getGoalSnapshot(goal).monthlyNeeded
}

function getGoalSuggestedWeeklySaving(goal: BudgetyarGoal) {
  return getGoalSnapshot(goal).weeklyNeeded
}

function getGoalTrackingModeLabel(goal: BudgetyarGoal) {
  return formatGoalModeLabel(goal.trackingMode ?? 'FIXED_MONEY')
}

function getGoalHealthLabel(goal: BudgetyarGoal) {
  return formatGoalHealthLabel(getGoalSnapshot(goal).healthLevel)
}

function getGoalScenario(goal: BudgetyarGoal) {
  return calculateGoalScenario(goal, goalTransactions.value, marketRates.value, todayKey.value)
}

function getGoalTransactions(goalId: string) {
  return goalTransactions.value.filter((transaction) => transaction.goalId === goalId).slice(0, 8)
}

async function refreshMarketRates() {
  if (marketRatesLoading.value) return
  const config = useRuntimeConfig()
  if (!config.public.releaseFeatures.marketRates) return
  if (!config.public.marketRatesKey) {
    marketRatesError.value = 'کلید API در تنظیمات محیطی ثبت نشده است.'
    return
  }
  marketRatesLoading.value = true
  marketRatesError.value = ''
  try {
    const response = await $fetch<any>(`https://api.brsapi.ir/Market/Gold_Currency.php?key=${encodeURIComponent(config.public.marketRatesKey)}`)
    const rows = Array.isArray(response)
      ? response
      : [
          ...(Array.isArray(response.gold) ? response.gold : []),
          ...(Array.isArray(response.currency) ? response.currency : []),
          ...(Array.isArray(response.data) ? response.data : []),
          ...(Array.isArray(response.result) ? response.result : []),
        ]
    const find = (symbols: string[]) => Number(rows.find((item: any) => symbols.includes(String(item.symbol).toUpperCase()))?.price ?? 0)
    marketRates.value = { usd: find(['USD', 'IR_USD']), gold18: find(['IR_GOLD_18K', 'GOLD_18K', 'IR_GOLD_18']), updatedAt: new Date().toISOString() }
    localStorage.setItem('budgetyar-market-rates-v1', JSON.stringify(marketRates.value))
  } catch {
    marketRatesError.value = 'دریافت قیمت‌ها انجام نشد؛ آخرین نرخ ذخیره‌شده را بررسی کن.'
  } finally {
    marketRatesLoading.value = false
  }
}

function resetRecurringForm(isSubscription = false) {
  editingRecurringItemId.value = null
  Object.assign(recurringForm, {
    title: '',
    type: 'expense',
    amount: 0,
    categoryId: 'other',
    frequency: 'monthly',
    startDate: todayKey.value,
    endDate: '',
    dueDay: currentJalaliDate.day,
    paymentMethod: 'cash',
    isSubscription: Boolean(isSubscription),
    isActive: true,
    reminderDaysBefore: 3,
    note: '',
  })
}

function addRecurringItem() {
  const title = recurringForm.title.trim()
  const amount = Math.max(0, Number(recurringForm.amount) || 0)
  if (!title || !amount || !recurringForm.startDate) return

  const existing = editingRecurringItemId.value ? recurringItems.value.find((item) => item.id === editingRecurringItemId.value) : undefined
  const item: BudgetyarRecurringItem = {
    id: existing?.id ?? String(Date.now()),
    title,
    type: recurringForm.type,
    amount,
    categoryId: recurringForm.type === 'expense' ? recurringForm.categoryId : undefined,
    frequency: recurringForm.frequency,
    startDate: normalizeJalaliDate(recurringForm.startDate),
    endDate: recurringForm.endDate ? normalizeJalaliDate(recurringForm.endDate) : undefined,
    dueDay: (recurringForm.frequency === 'monthly' || recurringForm.frequency === 'quarterly' || recurringForm.frequency === 'biannual')
      ? Math.min(31, Math.max(1, Math.trunc(Number(recurringForm.dueDay) || 1)))
      : undefined,
    paymentMethod: recurringForm.type === 'expense' ? recurringForm.paymentMethod : undefined,
    isSubscription: Boolean(recurringForm.isSubscription),
    isActive: Boolean(recurringForm.isActive),
    reminderDaysBefore: Math.max(0, Math.trunc(Number(recurringForm.reminderDaysBefore) || 0)),
    lastAppliedDate: existing?.lastAppliedDate,
    skippedDates: existing?.skippedDates ?? [],
    note: recurringForm.note.trim(),
    createdAt: existing?.createdAt ?? todayKey.value,
    updatedAt: todayKey.value,
  }

  const isSub = Boolean(recurringForm.isSubscription)
  recurringItems.value = existing ? recurringItems.value.map((entry) => (entry.id === existing.id ? item : entry)) : [item, ...recurringItems.value]
  resetRecurringForm(isSub)
  pushToast(existing ? (isSub ? 'اشتراک ویرایش شد ✅' : 'پرداخت تکراری ویرایش شد ✅') : (isSub ? 'اشتراک اضافه شد ✅' : 'پرداخت تکراری اضافه شد ✅'), true)
}

function editRecurringItem(item: BudgetyarRecurringItem) {
  editingRecurringItemId.value = item.id
  Object.assign(recurringForm, {
    title: item.title,
    type: item.type,
    amount: item.amount,
    categoryId: item.categoryId ?? 'other',
    frequency: item.frequency,
    startDate: item.startDate,
    endDate: item.endDate ?? '',
    dueDay: item.dueDay ?? currentJalaliDate.day,
    paymentMethod: item.paymentMethod ?? 'cash',
    isSubscription: Boolean(item.isSubscription),
    isActive: item.isActive,
    reminderDaysBefore: item.reminderDaysBefore,
    note: item.note ?? '',
  })
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

function updateRecurringItem(id: string, patch: Partial<BudgetyarRecurringItem>) {
  recurringItems.value = recurringItems.value.map((item) => (item.id === id ? { ...item, ...patch, updatedAt: todayKey.value } : item))
}

function deleteRecurringItem(id: string) {
  const item = recurringItems.value.find((entry) => entry.id === id)
  const isSub = Boolean(item?.isSubscription)
  const title = item ? ` «${item.title}»` : ''
  confirmDialog.executeWithConfirm(() => {
    recurringItems.value = recurringItems.value.filter((entry) => entry.id !== id)
    if (editingRecurringItemId.value === id) resetRecurringForm(isSub)
    pushToast(isSub ? 'اشتراک حذف شد 🗑️' : 'پرداخت دوره‌ای حذف شد 🗑️', true)
  }, {
    title: isSub ? '‏حذف اشتراک' : '‏حذف پرداخت دوره‌ای',
    message: `‏آیا از حذف${title} مطمئن هستید؟`,
    confirmText: '‏حذف',
    cancelText: '‏انصراف',
    tone: 'danger',
    icon: 'trash',
  })
}

function toggleRecurringItem(id: string) {
  const item = recurringItems.value.find((entry) => entry.id === id)
  if (item) updateRecurringItem(id, { isActive: !item.isActive })
}

function getRecurringNextDueDate(item: BudgetyarRecurringItem) {
  if (!item.isActive) return ''

  const handled = getHandledRecurringDates(item)
  let cursor = getPlanningRecurringNextDueDate({ ...item, lastAppliedDate: undefined }, item.startDate)
  while (cursor && (!item.endDate || cursor <= item.endDate)) {
    if (!handled.has(cursor)) return cursor
    cursor = nextRecurringOccurrence(item, cursor)
  }

  return ''
}

function markRecurringItemPaid(item: BudgetyarRecurringItem, dueDate = getRecurringNextDueDate(item)) {
  const current = recurringItems.value.find((entry) => entry.id === item.id)
  if (deviceReadBlocked.value || !current || !dueDate || getRecurringNextDueDate(current) !== dueDate) {
    pushToast('این نوبت قبلا ثبت شده است')
    return
  }

  transactions.value = [createTransactionFromRecurringItem(current, dueDate), ...transactions.value]
  updateRecurringItem(item.id, { lastAppliedDate: dueDate })
  pushToast(item.isSubscription ? 'تمدید اشتراک با موفقیت ثبت شد ✅' : 'نوبت تکراری به تراکنش تبدیل شد ✅', true)
}

function skipRecurringOccurrence(item: BudgetyarRecurringItem, dueDate = getRecurringNextDueDate(item)) {
  if (!dueDate) return

  updateRecurringItem(item.id, { skippedDates: [...new Set([...(item.skippedDates ?? []), dueDate])] })
  pushToast('این نوبت رد شد', true)
}

function createTransactionFromRecurringItem(item: BudgetyarRecurringItem, dueDate = getRecurringNextDueDate(item)): Transaction {
  return {
    id: nextTransactionId(),
    type: item.type,
    title: item.title,
    amount: item.amount,
    date: todayKey.value,
    category: item.type === 'expense' ? item.categoryId ?? 'other' : undefined,
    description: item.note,
    paymentMethod: item.type === 'expense' ? item.paymentMethod ?? 'cash' : undefined,
    isEssential: item.type === 'expense' ? true : undefined,
    isLoan: item.type === 'expense' ? false : undefined,
    sourceType: 'recurring',
    sourceId: item.id,
    sourceDate: dueDate || todayKey.value,
  }
}

function getRecurringStatus(item: BudgetyarRecurringItem) {
  const nextDue = getRecurringNextDueDate(item)
  if (!item.isActive) return 'inactive'
  if (!nextDue) return 'done'
  if (nextDue < todayKey.value) return 'overdue'
  if (nextDue === todayKey.value) return 'due'
  if (getJalaliDateDistance(todayKey.value, nextDue) <= item.reminderDaysBefore) return 'upcoming'

  return 'active'
}

function getRecurringStatusLabel(status: string) {
  const labels: Record<string, string> = {
    inactive: 'غیرفعال',
    done: 'تمام‌شده',
    overdue: 'عقب‌افتاده',
    due: 'امروز',
    upcoming: 'نزدیک',
    active: 'فعال',
  }

  return labels[status] ?? 'فعال'
}

function getMonthlyRecurringAmount(item: BudgetyarRecurringItem) {
  if (item.frequency === 'daily') return item.amount * 30
  if (item.frequency === 'weekly') return item.amount * 4
  if (item.frequency === 'yearly') return Math.round(item.amount / 12)
  if (item.frequency === 'biannual') return Math.round(item.amount / 6)
  if (item.frequency === 'quarterly') return Math.round(item.amount / 3)

  return item.amount
}

function getForecastDayCount() {
  if (cashflowForecastPeriod.value === 'next30Days') return 30
  if (cashflowForecastPeriod.value === 'next90Days') return 90

  return Math.max(1, getJalaliDateDistance(todayKey.value, currentMonthEndKey.value) + 1)
}

function getManualDebtDues(endDate: string) {
  const events: Array<{ date: string; amount: number; title: string }> = []
  for (const debt of independentDebts.value) {
    const monthly = debt.minimumMonthlyPayment + (debt.extraMonthlyPayment ?? 0)
    if (!monthly) continue
    const start = [debt.createdAt, debt.startDate].filter((date): date is string => !!date && !!parseJalaliInput(date))
      .map(normalizeJalaliDate).sort().at(-1) ?? todayKey.value
    const paidByMonth = new Map<string, number>()
    for (const payment of postedTransactions.value) {
      if (payment.type !== 'expense' || payment.sourceType !== 'manual' || payment.sourceId !== debt.id) continue
      const month = normalizeJalaliDate(payment.date).slice(0, 7)
      paidByMonth.set(month, (paidByMonth.get(month) ?? 0) + payment.amount)
    }
    const first = parseJalaliInput(start)!
    const currentMonth = todayKey.value.slice(0, 7)
    let remaining = debt.remainingAmount
    let arrears = 0
    for (let offset = 0; remaining > 0; offset++) {
      const month = addJalaliMonths(first, offset)
      const day = Math.min(debt.dueDay || 1, getJalaliMonthLength(month.year, month.month))
      const due = formatJalaliInputDate({ ...month, day })
      if (due > endDate) break
      if (due < start) continue
      const key = due.slice(0, 7)
      const paid = paidByMonth.get(key) ?? 0
      if (key < currentMonth) {
        arrears = Math.max(0, arrears + debt.minimumMonthlyPayment - paid)
        continue
      }
      const pastDue = Math.min(remaining, Math.max(0, arrears - paid))
      if (pastDue) events.push({ date: todayKey.value, amount: pastDue, title: debt.title })
      remaining -= pastDue
      const amount = Math.min(remaining, Math.max(0, monthly - Math.max(0, paid - arrears)))
      if (amount > 0) events.push({ date: due < todayKey.value ? todayKey.value : due, amount, title: debt.title })
      remaining -= amount
      arrears = 0
    }
  }
  return events
}

function getCashflowEvents(purchase?: Transaction) {
  const events: Array<{ date: string; amount: number; kind: 'income' | 'expense'; source?: 'recurring' | 'installment' | 'budget' }> = []
  const forecastDays = getForecastDayCount()
  const endDate = formatJalaliInputDate(addJalaliDays(currentJalaliDate, forecastDays - 1))
  const lastMonth = parseJalaliInput(endDate)!
  const planningEndDate = formatJalaliInputDate({ ...lastMonth, day: getJalaliMonthLength(lastMonth.year, lastMonth.month) })
  const scheduledEvents: typeof events = []

  for (const due of getManualDebtDues(planningEndDate)) {
    scheduledEvents.push({ date: due.date, amount: due.amount, kind: 'expense' })
  }
  scheduledEvents.push(...getForecastInstallmentEvents(
    unpaidInstallmentOccurrences.value.filter((item) => !item.scheduledPaymentDate), todayKey.value, planningEndDate,
  ))
  for (const item of purchase ? [...transactions.value, purchase] : transactions.value) {
    const date = normalizeJalaliDate(item.date)
    if (date <= todayKey.value || date > planningEndDate || item.sourceType === 'credit-payment') continue
    const source = item.sourceType === 'installment' || item.sourceType === 'recurring' ? item.sourceType : undefined
    scheduledEvents.push({ date, amount: item.amount, kind: item.type, source })
  }

  activeRecurringItems.value.forEach((item) => {
    getRecurringOccurrences(item, planningEndDate).forEach((count, date) => {
      scheduledEvents.push({ date, amount: item.amount * count, kind: item.type, source: 'recurring' })
    })
  })

  events.push(...scheduledEvents.filter((item) => item.date <= endDate))
  const scheduledByMonth = new Map<string, number>()
  for (const event of scheduledEvents) {
    if (event.kind !== 'expense') continue
    const month = event.date.slice(0, 7)
    scheduledByMonth.set(month, (scheduledByMonth.get(month) ?? 0) + event.amount)
  }

  const daysByMonth = new Map<string, string[]>()
  for (let index = 0; index < forecastDays; index += 1) {
    const date = formatJalaliInputDate(addJalaliDays(currentJalaliDate, index))
    const month = date.slice(0, 7)
    daysByMonth.set(month, [...(daysByMonth.get(month) ?? []), date])
  }
  for (const [month, days] of daysByMonth) {
    const [year, monthNumber] = month.split('/').map(Number)
    const monthEnd = formatJalaliInputDate({ year, month: monthNumber, day: getJalaliMonthLength(year, monthNumber) })
    const spent = postedTransactions.value
      .filter((item) => item.type === 'expense' && item.sourceType !== 'credit-payment' && normalizeJalaliDate(item.date).slice(0, 7) === month)
      .reduce((sum, item) => sum + item.amount, 0)
    const purchaseSpent = purchase && purchase.date <= todayKey.value && purchase.date.slice(0, 7) === month ? purchase.amount : 0
    const remaining = Math.max(0, totalBudget.value - spent - purchaseSpent - (scheduledByMonth.get(month) ?? 0))
    const monthlyDaysRemaining = getJalaliDateDistance(days[0]!, monthEnd) + 1
    const dailyAmount = Math.floor(remaining / monthlyDaysRemaining)
    const remainder = remaining % monthlyDaysRemaining
    for (const [index, date] of days.entries()) {
      const amount = dailyAmount + (index < remainder ? 1 : 0)
      if (amount > 0) events.push({ date, amount, kind: 'expense', source: 'budget' })
    }
  }

  return events
}

function getHandledRecurringDates(item: BudgetyarRecurringItem) {
  const handled = new Set(item.skippedDates ?? [])
  if (item.lastAppliedDate) handled.add(item.lastAppliedDate)
  for (const transaction of transactions.value) {
    if (transaction.sourceType === 'recurring' && transaction.sourceId === item.id && transaction.sourceDate) {
      handled.add(transaction.sourceDate)
    }
  }
  return handled
}

function getRecurringOccurrences(item: BudgetyarRecurringItem, endDate: string) {
  const occurrences = new Map<string, number>()
  const handled = getHandledRecurringDates(item)
  let cursor = getPlanningRecurringNextDueDate({ ...item, lastAppliedDate: undefined }, item.startDate)
  while (cursor && cursor <= endDate && (!item.endDate || cursor <= item.endDate)) {
    if (!handled.has(cursor)) {
      const date = cursor < todayKey.value ? todayKey.value : cursor
      occurrences.set(date, (occurrences.get(date) ?? 0) + 1)
    }
    cursor = nextRecurringOccurrence(item, cursor)
  }
  return occurrences
}

function getJalaliDateDistance(startDate: string, endDate: string) {
  const start = parseJalaliInput(startDate)
  const end = parseJalaliInput(endDate)
  if (!start || !end) return 0

  const startIso = toGregorian(start.year, start.month, start.day)
  const endIso = toGregorian(end.year, end.month, end.day)

  return Math.ceil((Date.parse(`${endIso}T00:00:00.000Z`) - Date.parse(`${startIso}T00:00:00.000Z`)) / 86400000)
}

function getDaysUntilDue(dueDate: string) {
  if (!dueDate) return 0
  if (dueDate === todayKey.value) return 0
  if (dueDate < todayKey.value) {
    return -getJalaliDateDistance(dueDate, todayKey.value)
  }
  return getJalaliDateDistance(todayKey.value, dueDate)
}

function buildPurchaseDecision() {
  const category = categoryTotals.value.find((item) => item.key === purchaseForm.categoryId)
  const weeklyCategory = weeklyCategoryBudgets.value.find((item) => item.key === purchaseForm.categoryId)
  const amount = Math.max(0, Number(purchaseForm.amount) || 0)
  const categoryBudget = category?.budget ?? 0
  const categorySpent = category?.spent ?? 0
  const weeklyBudget = weeklyCategory?.weeklyBudget ?? weeklyBudgetAllowance.value
  const weeklySpent = weeklyExpenseTransactions.value.filter((item) => item.category === purchaseForm.categoryId).reduce((sum, item) => sum + item.amount, 0)
  const beforeBalance = projectedEndOfMonthBalance.value
  const purchase = purchaseTransaction(0)
  let opening = balanceAfterCreditPayment.value
  if (purchase.date <= todayKey.value) {
    if (purchase.paymentMethod === 'credit') {
      const ledger = getCreditLedger([...postedTransactions.value, purchase])
      opening = cashBeforeCreditPayment.value - applyCreditAdjustments(ledger.months, creditAdjustments.value)
        .reduce((sum, month) => sum + month.remaining, 0)
    } else opening -= amount
  }
  const days = forecastDays(opening, purchase)
  const afterBalance = days.at(-1)?.projectedBalance ?? opening
  const decision = getPurchaseDecision({
    amount,
    categoryBudget,
    categorySpent,
    weeklyBudget,
    weeklySpent,
    projectedBalance: beforeBalance,
    projectedBalanceAfter: afterBalance,
    safeDailySpend: safeDailySpend.value,
    creditLimit: creditLimit.value,
    creditUsed: creditExpense.value,
    paymentMethod: purchaseForm.paymentMethod,
    isEssential: purchaseForm.isEssential,
    nonEssentialSpending: nonEssentialExpense.value,
    highPriorityGoalRemaining: activeGoals.value.filter((goal) => goal.priority === 'high').reduce((sum, goal) => sum + getGoalRemainingAmount(goal), 0),
    hasNearDueObligation: upcomingInstallments.value.length > 0 || upcomingRecurringItems.value.length > 0 || dueRecurringItems.value.length > 0,
  })

  return {
    ...decision,
    title: decision.level === 'safe' ? 'امن' : decision.level === 'caution' ? 'با احتیاط' : 'پرریسک',
    summary: getPurchaseDecisionSummary(decision.level),
    budgetImpact: {
      categoryBudget,
      categorySpent,
      categoryRemainingBefore: Math.max(categoryBudget - categorySpent, 0),
      categoryRemainingAfter: Math.max(categoryBudget - categorySpent - amount, 0),
      monthlyBudgetImpactPercent: Math.round((amount / Math.max(totalBudget.value, 1)) * 100),
      weeklyBudgetImpactPercent: Math.round((amount / Math.max(weeklyBudget, 1)) * 100),
    },
    cashflowImpact: {
      projectedBalanceBefore: beforeBalance,
      projectedBalanceAfter: afterBalance,
      safeDailySpendBefore: safeDailySpend.value,
      safeDailySpendAfter: dailySpendLimit(opening, days),
    },
    creditImpact: purchaseForm.paymentMethod === 'credit'
      ? {
          creditLimit: creditLimit.value,
          creditUsedBefore: creditExpense.value,
          creditUsedAfter: creditExpense.value + amount,
          creditRemainingAfter: Math.max(creditLimit.value - creditExpense.value - amount, 0),
        }
      : undefined,
    goalImpact: {
      delayedGoals: activeGoals.value
        .filter((goal) => goal.priority === 'high' && amount > getGoalSuggestedWeeklySaving(goal))
        .slice(0, 3)
        .map((goal) => ({
          goalId: goal.id,
          title: goal.title,
          estimatedDelayDays: Math.ceil(amount / Math.max(getGoalSuggestedWeeklySaving(goal), 1)) * 7,
        })),
    },
    suggestions: getPurchaseSuggestionTexts(decision.suggestions),
  }
}

function getPurchaseDecisionSummary(level: PurchaseDecisionResult['level']) {
  if (level === 'safe') return 'این خرید امن به نظر می‌رسد.'
  if (level === 'caution') return 'این خرید قابل انجام است، اما فشار بودجه‌ای ایجاد می‌کند.'

  return 'این خرید فعلا پرریسک است.'
}

function getPurchaseSuggestionTexts(suggestions: string[]) {
  const labels: Record<string, string> = {
    'reduce-amount': 'مبلغ را کاهش بده.',
    'delay-purchase': 'خرید را چند روز عقب بینداز.',
    'protect-cashflow': 'قبل از خرید، مانده نقدی پایان ماه را بررسی کن.',
    'prefer-cash': 'بهتر است با پول نقد بخری نه اعتبار.',
    'wait-72-hours': 'اگر ضروری نیست ۷۲ ساعت صبر کن.',
    'protect-goals': 'برای هدف‌های مهم، مبلغی را دست‌نخورده نگه دار.',
    'check-due-payments': 'سررسیدهای نزدیک را قبل از خرید پرداخت کن.',
  }

  return suggestions.map((item) => labels[item]).filter(Boolean)
}

function purchaseTransaction(id: number): Transaction {
  return {
    id,
    type: 'expense',
    title: purchaseForm.note.trim() || 'خرید برنامه‌ریزی‌شده',
    amount: Math.max(0, Number(purchaseForm.amount) || 0),
    date: normalizeJalaliDate(purchaseForm.date),
    category: purchaseForm.categoryId,
    description: purchaseForm.note,
    paymentMethod: purchaseForm.paymentMethod,
    isEssential: purchaseForm.isEssential,
    isLoan: false,
    sourceType: 'manual',
  }
}

function createPurchaseTransaction() {
  if (!purchaseForm.amount) return

  transactions.value = [purchaseTransaction(nextTransactionId()), ...transactions.value]
  Object.assign(purchaseForm, { amount: 0, categoryId: 'other', date: todayKey.value, isEssential: false, paymentMethod: 'cash', note: '' })
  pushToast('خرید به تراکنش تبدیل شد ✅', true)
}

function resetDebtForm() {
  editingDebtId.value = null
  Object.assign(debtForm, {
    title: '',
    type: 'loan',
    principalAmount: 0,
    remainingAmount: 0,
    interestRateAnnual: 0,
    minimumMonthlyPayment: 0,
    extraMonthlyPayment: 0,
    dueDay: currentJalaliDate.day,
    startDate: todayKey.value,
    targetPayoffDate: '',
    linkedInstallmentId: '',
    creditorName: '',
    priority: 'medium',
    isActive: true,
    note: '',
  })
}

function addDebt() {
  const title = debtForm.title.trim()
  const remainingAmount = Math.max(0, Number(debtForm.remainingAmount) || 0)
  if (!title || !remainingAmount) return

  const existing = editingDebtId.value ? debts.value.find((debt) => debt.id === editingDebtId.value) : undefined
  const debt: BudgetyarDebt = {
    id: existing?.id ?? String(Date.now()),
    title,
    type: debtForm.type,
    principalAmount: Math.max(remainingAmount, Number(debtForm.principalAmount) || remainingAmount),
    remainingAmount,
    interestRateAnnual: Math.max(0, Number(debtForm.interestRateAnnual) || 0),
    minimumMonthlyPayment: Math.max(0, Number(debtForm.minimumMonthlyPayment) || 0),
    extraMonthlyPayment: Math.max(0, Number(debtForm.extraMonthlyPayment) || 0),
    dueDay: Math.min(31, Math.max(1, Math.trunc(Number(debtForm.dueDay) || 1))),
    startDate: debtForm.startDate ? normalizeJalaliDate(debtForm.startDate) : undefined,
    targetPayoffDate: debtForm.targetPayoffDate ? normalizeJalaliDate(debtForm.targetPayoffDate) : undefined,
    linkedInstallmentId: debtForm.linkedInstallmentId || undefined,
    creditorName: debtForm.creditorName.trim(),
    priority: debtForm.priority,
    isActive: Boolean(debtForm.isActive),
    note: debtForm.note.trim(),
    createdAt: existing?.createdAt ?? todayKey.value,
    updatedAt: todayKey.value,
  }

  debts.value = existing ? debts.value.map((item) => (item.id === existing.id ? debt : item)) : [debt, ...debts.value]
  resetDebtForm()
  pushToast(existing ? 'بدهی ویرایش شد ✅' : 'بدهی اضافه شد ✅', true)
}

function editDebt(debt: BudgetyarDebt) {
  editingDebtId.value = debt.id
  Object.assign(debtForm, {
    title: debt.title,
    type: debt.type,
    principalAmount: debt.principalAmount,
    remainingAmount: debt.remainingAmount,
    interestRateAnnual: debt.interestRateAnnual ?? 0,
    minimumMonthlyPayment: debt.minimumMonthlyPayment,
    extraMonthlyPayment: debt.extraMonthlyPayment ?? 0,
    dueDay: debt.dueDay ?? currentJalaliDate.day,
    startDate: debt.startDate ?? todayKey.value,
    targetPayoffDate: debt.targetPayoffDate ?? '',
    linkedInstallmentId: debt.linkedInstallmentId ?? '',
    creditorName: debt.creditorName ?? '',
    priority: debt.priority,
    isActive: debt.isActive,
    note: debt.note ?? '',
  })
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

function updateDebt(id: string, patch: Partial<BudgetyarDebt>) {
  debts.value = debts.value.map((debt) => (debt.id === id ? { ...debt, ...patch, updatedAt: todayKey.value } : debt))
}

function deleteDebt(id: string) {
  const debt = debts.value.find((item) => item.id === id)
  const title = debt ? ` «${debt.title}»` : ''
  confirmDialog.executeWithConfirm(() => {
    debts.value = debts.value.filter((item) => item.id !== id)
    if (editingDebtId.value === id) resetDebtForm()
    pushToast('بدهی حذف شد 🗑️', true)
  }, {
    title: '‏حذف بدهی',
    message: `‏آیا از حذف پرونده بدهی${title} مطمئن هستید؟`,
    confirmText: '‏حذف بدهی',
    cancelText: '‏انصراف',
    tone: 'danger',
    icon: 'trash',
  })
}

function toggleDebt(id: string) {
  const debt = debts.value.find((item) => item.id === id)
  if (debt) updateDebt(id, { isActive: !debt.isActive })
}

function recordDebtPayment(debt: BudgetyarDebt, amount = 0) {
  const current = debts.value.find((item) => item.id === debt.id)
  if (deviceReadBlocked.value || !current?.isActive || !canEditPrivateAmount()) return
  const plan = installments.value.find((item) => String(item.id) === current.linkedInstallmentId)
  if (plan) {
    requestInstallmentPayment(plan)
    return
  }
  if (current.remainingAmount <= 0) return
  const rawAmount = amount || window.prompt('مبلغ پرداخت بدهی', formatMoneyInput(current.remainingAmount))
  if (rawAmount === null) return
  const value = typeof rawAmount === 'number' ? rawAmount : parseMoneyInput(rawAmount)
  if (!Number.isSafeInteger(value) || value <= 0 || value > current.remainingAmount) {
    pushToast('مبلغ پرداخت باید بیشتر از صفر و حداکثر برابر مانده بدهی باشد')
    return
  }

  updateDebt(current.id, { remainingAmount: current.remainingAmount - value })
  transactions.value = [{
    id: nextTransactionId(),
    type: 'expense',
    title: `پرداخت بدهی: ${debt.title}`,
    amount: value,
    date: todayKey.value,
    category: 'other',
    description: debt.note,
    paymentMethod: 'cash',
    isEssential: true,
    isLoan: false,
    sourceType: 'manual',
    sourceId: debt.id,
    sourceDate: todayKey.value,
  }, ...transactions.value]
  pushToast('پرداخت بدهی ثبت شد ✅', true)
}

function calculateDebtPayoffPlan(strategy: DebtPayoffStrategy): DebtPayoffPlan {
  return calculateAdvancedDebtPayoffPlan(activeDebts.value, strategy)
}

function resetCategorizationRuleForm() {
  editingCategorizationRuleId.value = null
  Object.assign(categorizationRuleForm, {
    title: '',
    isActive: true,
    matchType: 'contains',
    pattern: '',
    minAmount: 0,
    maxAmount: 0,
    merchantName: '',
    categoryId: 'other',
    transactionType: '',
    paymentMethod: '',
    priority: 10,
    applyToExisting: false,
  })
}

function addCategorizationRule() {
  const title = categorizationRuleForm.title.trim()
  if (!title) return

  const existing = editingCategorizationRuleId.value ? categorizationRules.value.find((rule) => rule.id === editingCategorizationRuleId.value) : undefined
  const rule: BudgetyarCategorizationRule = {
    id: existing?.id ?? String(Date.now()),
    title,
    isActive: Boolean(categorizationRuleForm.isActive),
    matchType: categorizationRuleForm.matchType,
    pattern: categorizationRuleForm.pattern.trim(),
    minAmount: Math.max(0, Number(categorizationRuleForm.minAmount) || 0),
    maxAmount: Math.max(0, Number(categorizationRuleForm.maxAmount) || 0),
    merchantName: categorizationRuleForm.merchantName.trim(),
    categoryId: categorizationRuleForm.categoryId,
    transactionType: categorizationRuleForm.transactionType || undefined,
    paymentMethod: categorizationRuleForm.paymentMethod || undefined,
    priority: Math.max(1, Math.trunc(Number(categorizationRuleForm.priority) || 10)),
    applyToExisting: Boolean(categorizationRuleForm.applyToExisting),
    createdAt: existing?.createdAt ?? todayKey.value,
    updatedAt: todayKey.value,
  }

  categorizationRules.value = existing ? categorizationRules.value.map((item) => (item.id === existing.id ? rule : item)) : [rule, ...categorizationRules.value]
  if (rule.applyToExisting) applyCategorizationRulesToAllTransactions()
  resetCategorizationRuleForm()
  pushToast(existing ? 'قانون ویرایش شد ✅' : 'قانون دسته‌بندی اضافه شد ✅', true)
}

function editCategorizationRule(rule: BudgetyarCategorizationRule) {
  editingCategorizationRuleId.value = rule.id
  Object.assign(categorizationRuleForm, {
    title: rule.title,
    isActive: rule.isActive,
    matchType: rule.matchType,
    pattern: rule.pattern ?? '',
    minAmount: rule.minAmount ?? 0,
    maxAmount: rule.maxAmount ?? 0,
    merchantName: rule.merchantName ?? '',
    categoryId: rule.categoryId,
    transactionType: rule.transactionType ?? '',
    paymentMethod: rule.paymentMethod ?? '',
    priority: rule.priority,
    applyToExisting: rule.applyToExisting,
  })
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

function updateCategorizationRule(id: string, patch: Partial<BudgetyarCategorizationRule>) {
  categorizationRules.value = categorizationRules.value.map((rule) => (rule.id === id ? { ...rule, ...patch, updatedAt: todayKey.value } : rule))
}

function deleteCategorizationRule(id: string) {
  if (id.startsWith('preset-')) {
    deletedDefaultRuleIds.value = [...new Set([...deletedDefaultRuleIds.value, id])]
  }
  categorizationRules.value = categorizationRules.value.filter((rule) => rule.id !== id)
  if (editingCategorizationRuleId.value === id) resetCategorizationRuleForm()
  pushToast('قانون حذف شد', true)
}

function toggleCategorizationRule(id: string) {
  const rule = categorizationRules.value.find((item) => item.id === id)
  if (rule) updateCategorizationRule(id, { isActive: !rule.isActive })
}

function matchTransactionCategoryRule(transaction: Transaction) {
  return activeCategorizationRules.value.find((rule) => matchCategorizationRule(rule, transaction))
}

function applyCategorizationRulesToTransaction(transaction: Transaction): Transaction {
  const rule = matchTransactionCategoryRule(transaction)
  if (!rule || transaction.type !== 'expense') return transaction

  return {
    ...transaction,
    ...resolveTransactionCategories(rule.categoryId, getTransactionSubCategories(transaction)),
    categoryCorrection: undefined,
    autoCategorized: true,
    categorizationRuleId: rule.id,
    merchantName: transaction.merchantName ?? rule.merchantName,
  }
}

function applyCategorizationRulesToAllTransactions() {
  let changedCount = 0
  transactions.value = transactions.value.map((transaction) => {
    const updated = applyCategorizationRulesToTransaction(transaction)
    if (updated !== transaction) changedCount += 1
    return updated
  })
  pushToast(`${toPersianNumber(changedCount)} تراکنش به‌روزرسانی شد`, true)
}

function suggestCategorizationRules() {
  const groups = new Map<string, { title: string; categories: Map<string, number> }>()
  for (const transaction of transactions.value) {
    if (transaction.type !== 'expense' || transaction.sourceType === 'credit-payment' || transaction.sourceType === 'installment'
      || !transaction.categoryCorrection || !transaction.category || !categories.value.some((category) => category.key === transaction.category)) continue
    const title = (transaction.merchantName || transaction.title).trim()
    if (title.length < 3 || title.length > 100) continue
    const token = title.toLocaleLowerCase()
    const group = groups.get(token) ?? { title, categories: new Map<string, number>() }
    group.categories.set(transaction.category, (group.categories.get(transaction.category) ?? 0) + 1)
    groups.set(token, group)
  }
  return [...groups.entries()].flatMap(([token, group]) => {
    if (group.categories.size !== 1 || categorizationRules.value.some((rule) =>
      (rule.pattern || rule.merchantName)?.trim().toLocaleLowerCase() === token)) return []
    const [categoryId, count] = [...group.categories][0]!
    return count >= 3 ? [{ title: group.title, categoryId, count }] : []
  }).sort((a, b) => b.count - a.count).slice(0, 5)
}

function acceptSuggestedCategorizationRule(suggestion: { title: string; categoryId: string }) {
  if (!suggestCategorizationRules().some((item) => item.title === suggestion.title && item.categoryId === suggestion.categoryId)) return
  categorizationRules.value = [{
    id: crypto.randomUUID(),
    title: `قانون ${suggestion.title}`,
    isActive: true,
    matchType: 'contains',
    pattern: suggestion.title,
    categoryId: suggestion.categoryId,
    transactionType: 'expense',
    priority: 10,
    applyToExisting: false,
    createdAt: todayKey.value,
    updatedAt: todayKey.value,
  }, ...categorizationRules.value]
  pushToast('پیشنهاد قانون پذیرفته شد ✅', true)
}

function bulkUpdateTransactionCategory(ids: number[], categoryId: string) {
  if (!categories.value.some((category) => category.key === categoryId)) return
  const selected = new Set(ids)
  transactions.value = transactions.value.map((transaction) => selected.has(transaction.id)
    && transaction.type === 'expense' && transaction.category !== categoryId
    ? { ...transaction, ...resolveTransactionCategories(categoryId, getTransactionSubCategories(transaction)), categoryCorrection: true,
      autoCategorized: undefined, categorizationRuleId: undefined } : transaction)
}

function updateIncomeSettings(patch: Partial<BudgetyarIncomeSettings>) {
  incomeSettings.value = { ...incomeSettings.value, ...patch, updatedAt: todayKey.value }
}

function applyRecommendedBudgetPlan() {
  const proceed = () => {
    const essentialKeys = ['food', 'transport', 'rent', 'bills', 'health', 'education']
    const flexibleKeys = categories.value.filter((category) => !essentialKeys.includes(category.key)).map((category) => category.key)
    const essentialShare = Math.round(recommendedEssentialBudget.value / Math.max(essentialKeys.length, 1))
    const flexibleShare = Math.round(recommendedFlexibleBudget.value / Math.max(flexibleKeys.length, 1))

    budgets.value = categories.value.map((category) => ({
      category: category.key,
      budget: essentialKeys.includes(category.key) ? essentialShare : flexibleShare,
    }))
    pushToast('بودجه پیشنهادی اعمال شد ✅', true)
  }

  confirmDialog.executeWithConfirm(proceed, {
    title: '‏به‌روزرسانی بودجه‌ها',
    message: 'بودجه‌های اصلی بر اساس پیشنهاد درآمد نامنظم به‌روزرسانی شوند؟',
    confirmText: '‏اعمال بودجه',
    cancelText: '‏انصراف',
    tone: 'primary',
  })
}

function getRecentMonthlyIncome(count: 3 | 6 | 12) {
  return Array.from({ length: count }, (_, index) => {
    const date = addJalaliMonths(currentJalaliDate, -index)
    const prefix = getJalaliMonthPrefix(date)
    return transactions.value
      .filter((transaction) => transaction.type === 'income' && normalizeJalaliDate(transaction.date).startsWith(prefix))
      .reduce((sum, transaction) => sum + transaction.amount, 0)
  })
}

function getIncomeWarningLabel(key: string) {
  if (key === 'budget-percent-total') return 'جمع درصدهای ضروری، پس‌انداز و منعطف باید ۱۰۰ باشد.'
  if (key === 'high-income-volatility') return 'نوسان درآمد بالاست؛ بودجه محافظه‌کارانه امن‌تر است.'

  return key
}

function getFinancialHealthLevelLabel(level: FinancialHealthLevel) {
  if (level === 'excellent') return 'عالی'
  if (level === 'good') return 'خوب'
  if (level === 'watch') return 'نیاز به توجه'

  return 'پرخطر'
}

function getExportDateStamp() {
  return new Date().toISOString().slice(0, 10)
}

function spreadsheetText(value: string | number | undefined) {
  const text = String(value ?? '')
  return typeof value === 'string' && text !== '-' && /^[\s\u200e\u200f]*[=+@-]/.test(text) ? `'${text}` : text
}

function escapeCsvCell(value: string | number | undefined) {
  return `"${spreadsheetText(value).replace(/"/g, '""')}"`
}

function escapeReportCell(value: string | number | undefined) {
  return spreadsheetText(value).replace(/[&<>]/g, (character) => (
    character === '&' ? '&amp;' : character === '<' ? '&lt;' : '&gt;'
  ))
}

function getSortedTransactions() {
  return [...transactions.value].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
}

function getTransactionCategoryLabel(item: Transaction) {
  if (item.type === 'income') return 'درآمد'
  return getCategory(item.category ?? 'other').label
}

function getPaymentMethodLabel(item: Transaction) {
  if (item.type === 'income') return '-'

  return item.paymentMethod === 'credit' ? 'اعتباری' : 'نقدی'
}

function getRiskLabel(level: CashflowRiskLevel) {
  if (level === 'safe') return 'امن'
  if (level === 'watch') return 'نیاز به توجه'

  return 'پرریسک'
}

function getNecessityLabel(item: Transaction) {
  if (item.type === 'income') return '-'

  return item.isEssential === false ? 'غیرضروری' : 'ضروری'
}

function buildCsvReport() {
  const headers = ['نوع', 'عنوان', 'دسته', 'تاریخ', 'مبلغ (تومان)', 'روش پرداخت', 'ضرورت', 'قرض به', 'توضیحات']
  const rows = getSortedTransactions().map((item) => [
    item.type === 'income' ? 'درآمد' : 'هزینه',
    item.title,
    getTransactionCategoryLabel(item),
    item.date,
    item.amount,
    getPaymentMethodLabel(item),
    getNecessityLabel(item),
    item.loanPerson ?? '',
    item.description ?? '',
  ])
  const installmentHeaders = ['عنوان قسط', 'دسته', 'مبلغ هر قسط (تومان)', 'سررسید بعدی', 'پرداخت شده', 'کل اقساط', 'وضعیت', 'روش پرداخت', 'توضیحات']
  const installmentRows = installmentSummaries.value.map((item) => [
    item.title,
    getCategory(item.category).label,
    item.amount,
    item.nextDueDate || '-',
    item.paidCount,
    item.totalCount,
    item.statusLabel,
    item.paymentMethod === 'credit' ? 'اعتباری' : 'نقدی',
    item.description ?? '',
  ])

  return `\uFEFF${[
    ['تراکنش‌ها'],
    headers,
    ...rows,
    [],
    ['قسط‌ها'],
    installmentHeaders,
    ...installmentRows,
  ].map((row) => row.map(escapeCsvCell).join(',')).join('\n')}`
}

function buildExcelReport() {
  const rows = getSortedTransactions().map((item) => `
    <tr>
      <td>${escapeReportCell(item.type === 'income' ? 'درآمد' : 'هزینه')}</td>
      <td>${escapeReportCell(item.title)}</td>
      <td>${escapeReportCell(getTransactionCategoryLabel(item))}</td>
      <td>${escapeReportCell(item.date)}</td>
      <td>${escapeReportCell(item.amount)}</td>
      <td>${escapeReportCell(getPaymentMethodLabel(item))}</td>
      <td>${escapeReportCell(getNecessityLabel(item))}</td>
      <td>${escapeReportCell(item.loanPerson ?? '')}</td>
      <td>${escapeReportCell(item.description ?? '')}</td>
    </tr>
  `).join('')
  const installmentRows = installmentSummaries.value.map((item) => `
    <tr>
      <td>${escapeReportCell(item.title)}</td>
      <td>${escapeReportCell(getCategory(item.category).label)}</td>
      <td>${escapeReportCell(item.amount)}</td>
      <td>${escapeReportCell(item.nextDueDate || '-')}</td>
      <td>${escapeReportCell(item.paidCount)}</td>
      <td>${escapeReportCell(item.totalCount)}</td>
      <td>${escapeReportCell(item.statusLabel)}</td>
      <td>${escapeReportCell(item.paymentMethod === 'credit' ? 'اعتباری' : 'نقدی')}</td>
      <td>${escapeReportCell(item.description ?? '')}</td>
    </tr>
  `).join('')

  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: Tahoma, sans-serif; direction: rtl; }
    table { width: 100%; border-collapse: collapse; }
    th, td { border: 1px solid #d7dde8; padding: 8px; text-align: right; }
    th { background: #eef4ff; }
  </style>
</head>
<body>
  <h1>گزارش جیب‌طلا</h1>
  <p>درآمد ماه: ${formatMoney(totalIncome.value)}</p>
  <p>هزینه ماه: ${formatMoney(totalExpense.value)}</p>
  <p>بدهی اعتبار تسویه‌نشده: ${formatMoney(creditExpense.value)}</p>
  <p>‏اقساط و پرداخت ماهانه بدهی تا پایان ماه: ${formatMoney(commitmentPlanDue.value)}</p>
  <p>خرج ضروری: ${formatMoney(essentialExpense.value)}</p>
  <p>خرج غیرضروری: ${formatMoney(nonEssentialExpense.value)}</p>
  <p>مانده بعد از تعهدات: ${formatMoney(balanceAfterCommitments.value)}</p>
  <h2>تراکنش‌ها</h2>
  <table>
    <thead>
      <tr><th>نوع</th><th>عنوان</th><th>دسته</th><th>تاریخ</th><th>مبلغ (تومان)</th><th>روش پرداخت</th><th>ضرورت</th><th>قرض به</th><th>توضیحات</th></tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>
  <h2>قسط‌ها</h2>
  <table>
    <thead>
      <tr><th>عنوان</th><th>دسته</th><th>مبلغ هر قسط (تومان)</th><th>سررسید بعدی</th><th>پرداخت شده</th><th>کل اقساط</th><th>وضعیت</th><th>روش پرداخت</th><th>توضیحات</th></tr>
    </thead>
    <tbody>${installmentRows}</tbody>
  </table>
</body>
</html>`
}

function buildBackupJson() {
  return JSON.stringify({
    ...snapshotExtraFields,
    app: 'budgetyar',
    version: 1,
    exportedAt: new Date().toISOString(),
    transactions: transactions.value,
    categories: categories.value,
    tags: tags.value,
    budgets: budgets.value,
    installments: installments.value,
    goals: goals.value,
    subscriptions: subscriptions.value,
    goalTransactions: goalTransactions.value,
    recurringItems: recurringItems.value,
    debts: debts.value,
    categorizationRules: categorizationRules.value,
    incomeSettings: incomeSettings.value,
    creditLimit: creditLimit.value,
    creditAdjustments: creditAdjustments.value,
    deletedDefaultRuleIds: deletedDefaultRuleIds.value,
    summary: {
      totalIncome: totalIncome.value,
      totalExpense: totalExpense.value,
      creditLimit: creditLimit.value,
      creditExpense: creditExpense.value,
      creditRemaining: creditRemaining.value,
      essentialExpense: essentialExpense.value,
      nonEssentialExpense: nonEssentialExpense.value,
      loanedExpense: loanedExpense.value,
      monthlyInstallmentDue: monthlyInstallmentDue.value,
      commitmentInstallmentDue: commitmentInstallmentDue.value,
      totalGoalsTarget: totalGoalsTarget.value,
      totalGoalsSaved: totalGoalsSaved.value,
      monthlyRecurringIncomeTotal: monthlyRecurringIncomeTotal.value,
      monthlyRecurringExpenseTotal: monthlyRecurringExpenseTotal.value,
      totalDebtRemaining: totalDebtRemaining.value,
      financialHealthScore: financialHealthScore.value.totalScore,
      recommendedBudgetBase: recommendedBudgetBase.value,
      balanceAfterCommitments: balanceAfterCommitments.value,
      balance: balance.value,
      totalBudget: totalBudget.value,
    },
  }, null, 2)
}

function buildCloudSnapshotJson() {
  const snapshot = JSON.parse(buildBackupJson()) as Record<string, unknown>
  delete snapshot.exportedAt
  return JSON.stringify(snapshot)
}

function emptyAccountSnapshot(): Record<string, unknown> {
  return {
    app: 'budgetyar', version: 1, transactions: [], categories: [...defaultCategories], tags: [], budgets: [],
    installments: [], subscriptions: [], goals: [], goalTransactions: [], recurringItems: [], debts: [],
    categorizationRules: [], incomeSettings: {}, creditLimit: 0, creditAdjustments: {},
  }
}

async function switchLocalAccount(nextAccountId: string) {
  if (nextAccountId === cloudAccountId) return
  const currentSnapshot = buildCloudSnapshotJson()
  const emptySnapshot = JSON.stringify(emptyAccountSnapshot())
  const plan = planLocalAccountSwitch(cloudAccountId, nextAccountId, currentSnapshot, localStorage.getItem(localAccountKey(nextAccountId)), emptySnapshot)
  const target = plan.restore ? parseBackupFile(plan.restore) : JSON.parse(currentSnapshot)
  validateBackupRecords(target)
  await commitBackupRecord(target, [...plan.saves, [CLOUD_SETTINGS_STORAGE_KEY, JSON.stringify({
    version: 0, storageMode: storageMode.value, dirty: false, accountId: nextAccountId,
  })]])
}

function persistCloudConfiguration() {
  saveDeviceValue(CLOUD_SETTINGS_STORAGE_KEY, () => JSON.stringify({
    version: cloudSnapshotVersion.value,
    conflict: cloudConflict.value,
    storageMode: storageMode.value,
    dirty: cloudDirty.value,
    accountId: cloudAccountId,
  }))
}

function restoreCloudConfiguration() {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(CLOUD_SETTINGS_STORAGE_KEY) ?? '{}')
    if (!isRecord(saved)) throw new Error('Invalid cloud settings')
    cloudSnapshotVersion.value = typeof saved.version === 'number' ? Math.max(0, saved.version) : 0
    storageMode.value = saved.storageMode === 'cloud' ? 'cloud' : 'local'
    cloudDirty.value = saved.dirty === true
    cloudConflict.value = saved.conflict === true
    cloudAccountId = typeof saved.accountId === 'string' ? saved.accountId : ''
    if ('apiUrl' in saved || 'apiToken' in saved) persistCloudConfiguration()
  } catch {
    deviceReadBlocked.value = true
    deviceStorageError.value = true
    storageMode.value = 'local'
    cloudDirty.value = false
  }
}

function persistCloudVersion(version: number) {
  cloudSnapshotVersion.value = Math.max(0, version)
  persistCloudConfiguration()
}

function setStorageMode(mode: StorageMode) {
  storageMode.value = mode
  if (mode === 'local') {
    cloudReadyForAutoSync = false
    if (cloudAutoSyncTimer) clearTimeout(cloudAutoSyncTimer)
    cloudAutoSyncTimer = null
    cloudSyncStatus.value = 'idle'
    cloudSyncMessage.value = 'داده‌ها فقط روی همین دستگاه ذخیره می‌شوند'
  } else {
    cloudReadyForAutoSync = false
    cloudSyncMessage.value = 'برای شروع، داده‌های این دستگاه را منتقل یا داده‌های ابری را دریافت کنید'
    void checkCloudSession()
  }
  persistCloudConfiguration()
}

async function checkCloudSession() {
  if (deviceReadBlocked.value) return false
  let switchingAccount = false
  cloudAuthStatus.value = 'checking'
  try {
    const auth = useAuth()
    await auth.refreshAuth()
    const accountId = auth.currentUser.value?.id || ''
    if (accountId !== cloudAccountId) {
      switchingAccount = true
      cloudReadyForAutoSync = false
      if (cloudAutoSyncTimer) clearTimeout(cloudAutoSyncTimer)
      cloudAutoSyncTimer = null
      await switchLocalAccount(accountId)
      cloudSnapshotVersion.value = 0
      cloudDirty.value = false
      cloudConflict.value = false
      cloudSyncStatus.value = 'idle'
      cloudSyncMessage.value = ''
      cloudLastSnapshotJson = ''
      cloudAccountId = accountId
      localHistoryRevision.value += 1
      persistCloudConfiguration()
    }
    cloudAuthStatus.value = accountId ? 'authenticated' : 'unauthenticated'
    cloudAuthMessage.value = accountId ? '' : 'برای استفاده از فضای ابری وارد حساب شوید'
    return Boolean(accountId)
  } catch (error) {
    if (switchingAccount) {
      deviceReadBlocked.value = true
      deviceStorageError.value = true
      cloudReadyForAutoSync = false
    }
    cloudAuthStatus.value = 'unavailable'
    cloudAuthMessage.value = error instanceof Error ? error.message : 'اتصال ابری در دسترس نیست'
    return false
  }
}

async function cloudRequest(init: RequestInit = {}) {
  const response = await requestCloudApi('/api/cloud-sync', {
    ...init,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...init.headers },
  })
  if (response.status === 401) {
    cloudAuthStatus.value = 'unauthenticated'
    cloudReadyForAutoSync = false
    void checkCloudSession()
  }
  return response
}

async function testCloudConnection() {
  cloudSyncStatus.value = 'working'
  cloudSyncMessage.value = 'در حال بررسی اتصال…'
  try {
    const response = await cloudRequest()
    const result = await response.json() as { error?: string }
    if (!response.ok && response.status !== 404) throw new Error(result.error || 'اتصال به بک‌اند ناموفق بود')
    cloudSyncStatus.value = 'success'
    cloudSyncMessage.value = response.status === 404
      ? 'اتصال برقرار است؛ هنوز داده‌ای در فضای ابری وجود ندارد'
      : 'اتصال به بک‌اند و دیتابیس برقرار است'
    pushToast('اتصال ابری برقرار است ✅')
  } catch (error) {
    cloudSyncStatus.value = 'error'
    cloudSyncMessage.value = error instanceof Error ? error.message : 'اتصال به بک‌اند ناموفق بود'
    pushToast(cloudSyncMessage.value)
  }
}

async function syncCloudSnapshot(silent = false, activateCloud = false) {
  if (deviceReadBlocked.value || deviceLoading || deviceStorageError.value || cloudConflict.value || cloudSyncStatus.value === 'working') return false
  const expectedAccount = cloudAccountId
  cloudSyncStatus.value = 'working'
  cloudSyncMessage.value = 'در حال ارسال داده‌ها…'
  try {
    const snapshotJson = buildCloudSnapshotJson()
    const response = await cloudRequest({
      method: 'PUT',
      body: JSON.stringify({
        expectedVersion: cloudSnapshotVersion.value,
        data: JSON.parse(snapshotJson),
      }),
    })
    const result = await response.json() as { version?: number, error?: string }
    if (cloudAccountId !== expectedAccount) return false
    if (response.status === 409) {
      cloudConflict.value = true
      cloudReadyForAutoSync = false
      if (cloudAutoSyncTimer) clearTimeout(cloudAutoSyncTimer)
      cloudAutoSyncTimer = null
      throw new Error('‏نسخهٔ ابری تغییر کرده است. قبل از ادامه، از داده‌های این دستگاه پشتیبان بگیرید.')
    }
    if (!response.ok) throw new Error(result.error || 'ارسال داده‌ها ناموفق بود')
    if (activateCloud) storageMode.value = 'cloud'
    cloudReadyForAutoSync = storageMode.value === 'cloud' && cloudAuthStatus.value === 'authenticated'
    cloudDirty.value = buildCloudSnapshotJson() !== snapshotJson
    cloudLastSnapshotJson = snapshotJson
    persistCloudVersion(Number(result.version) || 0)
    cloudSyncStatus.value = 'success'
    cloudSyncMessage.value = 'داده‌ها با فضای ابری همگام شدند'
    if (!silent) pushToast('همگام‌سازی ابری انجام شد ✅')
    return true
  } catch (error) {
    if (cloudAccountId !== expectedAccount) return false
    cloudDirty.value = true
    persistCloudConfiguration()
    cloudSyncStatus.value = 'error'
    cloudSyncMessage.value = error instanceof Error ? error.message : 'همگام‌سازی ابری ناموفق بود'
    if (!silent) pushToast(cloudSyncMessage.value)
    return false
  }
}

async function uploadCloudSnapshot() {
  await syncCloudSnapshot(false, storageMode.value === 'cloud')
}

async function migrateLocalDataToCloud() {
  const expectedAccount = cloudAccountId
  if (cloudSnapshotVersion.value > 0) {
    const ok = await confirmDialog.askConfirm({
      title: '‏جایگزینی داده‌های ابری',
      message: 'داده‌های ابری با اطلاعات فعلی این دستگاه جایگزین شوند؟',
      confirmText: '‏جایگزینی',
      cancelText: '‏انصراف',
      tone: 'warning',
    })
    if (!ok) return
  }
  if (cloudAccountId === expectedAccount) await syncCloudSnapshot(false, true)
}

function applyBackupRecord(backup: Record<string, unknown>) {
  if (backup.app !== 'budgetyar') throw new Error('این فایل بکاپ جیب‌طلا نیست')
  validateBackupRecords(parseBackupFile(JSON.stringify(backup)))
  const known = new Set(['app', 'version', 'exportedAt', 'summary', ...Object.keys(deviceFields)])
  snapshotExtraFields = Object.fromEntries(Object.entries(backup).filter(([key]) => !known.has(key)))
  const summary = isRecord(backup.summary) ? backup.summary : {}
  transactions.value = restoreTransactions(backup.transactions)
  categories.value = restoreCategories(backup.categories)
  tags.value = Array.isArray(backup.tags) ? restoreTags(backup.tags) : []
  migrateLegacyTags()
  budgets.value = restoreBudgets(backup.budgets)
  installments.value = restoreInstallments(backup.installments)
  goals.value = restoreGoals(backup.goals)
  subscriptions.value = restoreSubscriptions(backup.subscriptions)
  goalTransactions.value = restoreGoalTransactions(backup.goalTransactions)
  if (!goalTransactions.value.length) goalTransactions.value = seedGoalTransactionsFromLegacyGoals(goals.value)
  goals.value.forEach((goal) => refreshGoalState(goal.id))
  recurringItems.value = restoreRecurringItems(backup.recurringItems)
  debts.value = restoreDebts(backup.debts)
  categorizationRules.value = restoreCategorizationRules(backup.categorizationRules)
  deletedDefaultRuleIds.value = Array.isArray(backup.deletedDefaultRuleIds) ? [...backup.deletedDefaultRuleIds] : []
  incomeSettings.value = restoreIncomeSettings(backup.incomeSettings)
  creditLimit.value = Math.max(0, Number(backup.creditLimit ?? summary.creditLimit ?? 0) || 0)
  creditAdjustments.value = restoreCreditAdjustments(backup.creditAdjustments)
  pruneLegacyTagCategories()
  selectedCategory.value = 'همه'
  selectedType.value = 'همه'
  query.value = ''
  dateRange.start = ''
  dateRange.end = ''
}

async function fetchCloudSnapshot(confirmReplace: boolean, silent: boolean) {
  if (deviceReadBlocked.value) return false
  const expectedAccount = cloudAccountId
  const original = buildCloudSnapshotJson()
  if (confirmReplace) {
    const ok = await confirmDialog.askConfirm({
      title: '‏دریافت داده‌های ابری',
      message: 'داده‌های ابری جایگزین داده‌های فعلی این دستگاه شوند؟ تغییرات ثبت‌نشده روی دستگاه بازنویسی خواهند شد.',
      confirmText: '‏جایگزینی داده‌های فعلی',
      cancelText: '‏انصراف',
      tone: 'danger',
    })
    if (!ok) return false
  }
  if (cloudAccountId !== expectedAccount || cloudSyncStatus.value === 'working') return false
  cloudSyncStatus.value = 'working'
  cloudSyncMessage.value = 'در حال دریافت داده‌ها…'
  try {
    const response = await cloudRequest()
    const result = await response.json() as { version?: number, data?: unknown, error?: string }
    if (!response.ok) throw new Error(result.error || 'دریافت داده‌ها ناموفق بود')
    if (!isRecord(result.data)) throw new Error('پاسخ بک‌اند معتبر نیست')
    if (cloudAccountId !== expectedAccount || buildCloudSnapshotJson() !== original) throw new Error('‏حساب یا اطلاعات تغییر کرده است؛ دریافت را دوباره انجام دهید.')
    const historyBefore = localHistorySnapshot()
    localStorage.setItem(backupRecoveryKey(expectedAccount), buildBackupJson())
    await commitBackupRecord(result.data)
    storageMode.value = 'cloud'
    cloudReadyForAutoSync = true
    cloudDirty.value = false
    cloudConflict.value = false
    cloudLastSnapshotJson = buildCloudSnapshotJson()
    persistCloudVersion(Number(result.version) || 0)
    recordLocalHistory('cloud-download', '', historyBefore)
    cloudSyncStatus.value = 'success'
    cloudSyncMessage.value = 'داده‌های ابری روی این دستگاه بازیابی شدند'
    if (!silent) pushToast('داده‌های ابری بازیابی شدند ✅')
    return true
  } catch (error) {
    if (cloudAccountId !== expectedAccount) return false
    cloudReadyForAutoSync = !cloudConflict.value && storageMode.value === 'cloud' && cloudAuthStatus.value === 'authenticated'
    cloudSyncStatus.value = 'error'
    cloudSyncMessage.value = error instanceof Error ? error.message : 'دریافت داده‌ها ناموفق بود'
    if (!silent) pushToast(cloudSyncMessage.value)
    return false
  }
}

async function downloadCloudSnapshot() {
  await fetchCloudSnapshot(true, false)
}

function scheduleCloudAutoSync() {
  if (deviceReadBlocked.value || deviceLoading || deviceStorageError.value) return
  if (storageMode.value !== 'cloud' || !cloudReadyForAutoSync) return
  const snapshotJson = buildCloudSnapshotJson()
  if (!cloudLastSnapshotJson || snapshotJson === cloudLastSnapshotJson) return
  cloudDirty.value = true
  persistCloudConfiguration()
  if (cloudAutoSyncTimer) clearTimeout(cloudAutoSyncTimer)
  cloudAutoSyncTimer = setTimeout(() => {
    cloudAutoSyncTimer = null
    void syncCloudSnapshot(true)
  }, 1200)
}

function handleAccountChanged() {
  cloudReadyForAutoSync = false
  if (cloudAutoSyncTimer) clearTimeout(cloudAutoSyncTimer)
  cloudAutoSyncTimer = null
  void checkCloudSession()
}

function handleDeviceStorageChanged(event: StorageEvent) {
  if (event.storageArea !== localStorage) return
  if (event.key === null || event.key === DEVICE_JOURNAL_KEY || event.key === CLOUD_SETTINGS_STORAGE_KEY
    || Object.values(deviceFields).includes(event.key as typeof deviceFields[keyof typeof deviceFields])) {
    deviceReadBlocked.value = true
    deviceStorageError.value = true
    isModalOpen.value = false
    isMobileMenuOpen.value = false
    cloudReadyForAutoSync = false
    if (cloudAutoSyncTimer) clearTimeout(cloudAutoSyncTimer)
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function restoreCreditAdjustments(value: unknown): Record<string, number> {
  if (!isRecord(value)) return {}
  return Object.fromEntries(Object.entries(value).filter(([month, amount]) =>
    /^\d{4}\/(0[1-9]|1[0-2])$/.test(month)
      && typeof amount === 'number' && Number.isFinite(amount) && amount > 0 && amount <= 1e13,
  )) as Record<string, number>
}

function restoreCategories(value: unknown) {
  if (!Array.isArray(value)) return [...defaultCategories]

  const restored = value.filter((item): item is Category =>
    isRecord(item) &&
    typeof item.key === 'string' &&
    typeof item.label === 'string' &&
    typeof item.icon === 'string' &&
    typeof item.color === 'string',
  )

  return restored.length && restored.some((category) => category.key === 'other') ? restored : [...defaultCategories]
}

function restoreBudgets(value: unknown) {
  if (!Array.isArray(value)) return []

  return value.filter((item): item is BudgetGoal =>
    isRecord(item) &&
    typeof item.category === 'string' &&
    typeof item.budget === 'number',
  )
}

function restoreTransactions(value: unknown) {
  if (!Array.isArray(value)) return []

  return value.filter((item): item is Transaction =>
    isRecord(item) &&
    typeof item.id === 'number' &&
    (item.type === 'income' || item.type === 'expense') &&
    typeof item.title === 'string' &&
    typeof item.amount === 'number' &&
    typeof item.date === 'string',
  )
}

function restoreInstallments(value: unknown) {
  if (!Array.isArray(value)) return []

  return value.filter((item): item is InstallmentPlan =>
    isRecord(item) &&
    typeof item.id === 'number' &&
    typeof item.title === 'string' &&
    typeof item.amount === 'number' &&
    typeof item.category === 'string' &&
    typeof item.startDate === 'string' &&
    typeof item.dueDay === 'number' &&
    typeof item.totalCount === 'number' &&
    typeof item.paidCount === 'number' &&
    (item.paymentMethod === 'cash' || item.paymentMethod === 'credit'),
  )
}

function restoreGoals(value: unknown) {
  if (!Array.isArray(value)) return []

  return value.filter((item): item is BudgetyarGoal =>
    isRecord(item) &&
    typeof item.id === 'string' &&
    typeof item.title === 'string' &&
    typeof item.targetAmount === 'number' &&
    typeof item.savedAmount === 'number' &&
    (item.priority === 'low' || item.priority === 'medium' || item.priority === 'high'),
  ).map((item) => ({
    ...item,
    unit: item.unit === 'goldGram' || item.unit === 'silverGram' || item.unit === 'usd' ? item.unit : 'irr',
    trackingMode: item.trackingMode === 'ASSET_FUNDING' || item.trackingMode === 'ASSET_HOLDING' ? item.trackingMode : 'FIXED_MONEY',
    baseCurrency: item.baseCurrency === 'usd' ? 'usd' : 'irr',
    targetQuantity: typeof item.targetQuantity === 'number' ? item.targetQuantity : undefined,
    assetCode: typeof item.assetCode === 'string' ? item.assetCode : undefined,
    targetValuePolicy: item.targetValuePolicy === 'INFLATION_INDEXED' || item.targetValuePolicy === 'MARKET_LINKED' ? item.targetValuePolicy : 'NOMINAL',
    inflationRate: typeof item.inflationRate === 'number' ? item.inflationRate : 0,
    priceSource: typeof item.priceSource === 'string' ? item.priceSource : undefined,
    contributionFrequency: item.contributionFrequency === 'weekly' || item.contributionFrequency === 'monthly' || item.contributionFrequency === 'salary-day' || item.contributionFrequency === 'custom' ? item.contributionFrequency : 'monthly',
    plannedContribution: typeof item.plannedContribution === 'number' ? item.plannedContribution : 0,
    reminderPolicy: item.reminderPolicy === 'every-week' || item.reminderPolicy === 'manual' || item.reminderPolicy === 'none' ? item.reminderPolicy : 'before-due',
    commitmentMode: item.commitmentMode === 'SOFT_WARNING' || item.commitmentMode === 'REQUIRE_REASON' || item.commitmentMode === 'COOLING_OFF' ? item.commitmentMode : 'NONE',
    coolingOffPeriod: typeof item.coolingOffPeriod === 'number' ? item.coolingOffPeriod : 0,
    isArchived: Boolean(item.isArchived),
    status: item.status === 'paused' || item.status === 'completed' || item.status === 'archived' ? item.status : 'active',
    createdAt: typeof item.createdAt === 'string' ? item.createdAt : todayKey.value,
    updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : todayKey.value,
  }))
}

function restoreGoalTransactions(value: unknown) {
  if (!Array.isArray(value)) return []

  return value.filter((item): item is BudgetyarGoalTransaction =>
    isRecord(item) &&
    typeof item.id === 'string' &&
    typeof item.goalId === 'string' &&
    typeof item.baseAmount === 'number' &&
    typeof item.quantity === 'number' &&
    typeof item.unitPrice === 'number' &&
    typeof item.fee === 'number' &&
    typeof item.occurredAt === 'string' &&
    typeof item.createdAt === 'string' &&
    typeof item.idempotencyKey === 'string' &&
    (item.type === 'DEPOSIT' || item.type === 'WITHDRAWAL' || item.type === 'TRANSFER_IN' || item.type === 'TRANSFER_OUT' || item.type === 'ADJUSTMENT' || item.type === 'ASSET_PURCHASE' || item.type === 'ASSET_SALE'),
  ).map((item) => ({
    ...item,
    currency: item.currency === 'usd' ? 'usd' : 'irr',
    assetCode: typeof item.assetCode === 'string' ? item.assetCode : undefined,
    note: typeof item.note === 'string' ? item.note : undefined,
    sourceAccountId: typeof item.sourceAccountId === 'string' ? item.sourceAccountId : undefined,
    relatedTransactionId: typeof item.relatedTransactionId === 'string' ? item.relatedTransactionId : undefined,
  }))
}

function seedGoalTransactionsFromLegacyGoals(goalList = goals.value) {
  const seeded: BudgetyarGoalTransaction[] = []
  goalList.forEach((goal) => {
    const hasLedger = goalTransactions.value.some((transaction) => transaction.goalId === goal.id)
    if (hasLedger || goal.savedAmount <= 0) return
    seeded.push(buildGoalTransaction(goal, 'ADJUSTMENT', goal.savedAmount, 'مقدار اولیه هدف'))
  })

  return seeded
}

function restoreRecurringItems(value: unknown) {
  if (!Array.isArray(value)) return []

  return value.filter((item): item is BudgetyarRecurringItem =>
    isRecord(item) &&
    typeof item.id === 'string' &&
    typeof item.title === 'string' &&
    (item.type === 'income' || item.type === 'expense') &&
    typeof item.amount === 'number' &&
    (item.frequency === 'daily' || item.frequency === 'weekly' || item.frequency === 'monthly' || item.frequency === 'yearly') &&
    typeof item.startDate === 'string',
  ).map((item) => ({
    ...item,
    isSubscription: Boolean(item.isSubscription),
    isActive: item.isActive !== false,
    reminderDaysBefore: Math.max(0, Number(item.reminderDaysBefore) || 0),
    skippedDates: Array.isArray(item.skippedDates) ? item.skippedDates.filter((date): date is string => typeof date === 'string') : [],
    createdAt: typeof item.createdAt === 'string' ? item.createdAt : todayKey.value,
    updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : todayKey.value,
  }))
}

function restoreDebts(value: unknown) {
  if (!Array.isArray(value)) return []

  return value.filter((item): item is BudgetyarDebt =>
    isRecord(item) &&
    typeof item.id === 'string' &&
    typeof item.title === 'string' &&
    typeof item.principalAmount === 'number' &&
    typeof item.remainingAmount === 'number' &&
    typeof item.minimumMonthlyPayment === 'number',
  ).map((item) => ({
    ...item,
    type: item.type ?? 'other',
    priority: item.priority ?? 'medium',
    isActive: item.isActive !== false,
    createdAt: typeof item.createdAt === 'string' ? item.createdAt : todayKey.value,
    updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : todayKey.value,
  }))
}

function restoreCategorizationRules(value: unknown) {
  if (!Array.isArray(value)) return []

  return value.filter((item): item is BudgetyarCategorizationRule =>
    isRecord(item) &&
    typeof item.id === 'string' &&
    typeof item.title === 'string' &&
    typeof item.categoryId === 'string' &&
    typeof item.priority === 'number',
  ).map((item) => ({
    ...item,
    isActive: item.isActive !== false,
    matchType: item.matchType ?? 'contains',
    applyToExisting: Boolean(item.applyToExisting),
    createdAt: typeof item.createdAt === 'string' ? item.createdAt : todayKey.value,
    updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : todayKey.value,
  }))
}

function buildDefaultCategorizationRules(): BudgetyarCategorizationRule[] {
  return defaultCategorizationRuleTemplates.map((template) => {
    const preferredCategory = categories.value.find((category) => category.label === template.preferredCategory)
    const fallbackCategory = categories.value.find((category) => category.key === template.fallbackCategory)

    return {
      id: `preset-${template.id}`,
      title: template.title,
      isActive: true,
      matchType: 'contains',
      pattern: template.pattern,
      categoryId: preferredCategory?.key ?? fallbackCategory?.key ?? 'other',
      transactionType: 'expense',
      priority: 20,
      applyToExisting: false,
      createdAt: todayKey.value,
      updatedAt: todayKey.value,
    }
  })
}

function restoreIncomeSettings(value: unknown) {
  if (!isRecord(value)) return { ...defaultIncomeSettings }

  return {
    ...defaultIncomeSettings,
    ...value,
    historyMonths: value.historyMonths === 6 || value.historyMonths === 12 ? value.historyMonths : 3,
    updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : todayKey.value,
  } as BudgetyarIncomeSettings
}

const backupImportBusy = ref(false)
const deviceStorageError = ref(false)
const deviceReadBlocked = ref(false)
const deletedDefaultRuleIds = ref<string[]>([])
let snapshotExtraFields: Record<string, unknown> = {}
let deviceLoading = false
const failedDeviceWrites = new Set<string>()

function saveDeviceValue(key: string, serialize: () => string) {
  if (deviceReadBlocked.value || deviceLoading) return
  try {
    localStorage.setItem(key, serialize())
    failedDeviceWrites.delete(key)
  } catch {
    failedDeviceWrites.add(key)
    cloudReadyForAutoSync = false
    if (cloudAutoSyncTimer) clearTimeout(cloudAutoSyncTimer)
  }
  deviceStorageError.value = deviceReadBlocked.value || failedDeviceWrites.size > 0
}

function retryDeviceStorage() {
  if (deviceReadBlocked.value) {
    if (loadDeviceData()) void checkCloudSession()
    return
  }
  persistDeviceSnapshot()
  saveDeviceValue(THEME_STORAGE_KEY, () => themeMode.value)
  persistCloudConfiguration()
}

function persistDeviceSnapshot(extra: Array<[string, string | null]> = []) {
  if (deviceReadBlocked.value || deviceLoading) return false
  try {
    const snapshot = JSON.parse(buildBackupJson()) as Record<string, unknown>
    validateBackupRecords(parseBackupFile(JSON.stringify(snapshot)))
    writeDeviceBatch(localStorage, [
      ...Object.entries(deviceFields).map(([field, key]): [string, string] =>
        [key, JSON.stringify(field === 'snapshotExtras' ? snapshotExtraFields : snapshot[field])]),
      [DEVICE_SCHEMA_KEY, '1'],
      ...extra,
    ])
    failedDeviceWrites.delete('finance')
    for (const [key] of extra) failedDeviceWrites.delete(key)
  } catch {
    failedDeviceWrites.add('finance')
    cloudReadyForAutoSync = false
    if (cloudAutoSyncTimer) clearTimeout(cloudAutoSyncTimer)
  }
  deviceStorageError.value = deviceReadBlocked.value || failedDeviceWrites.size > 0
  return !failedDeviceWrites.has('finance')
}

function loadDeviceData() {
  const previous = buildBackupJson()
  deviceLoading = true
  try {
    recoverDeviceWrite(localStorage)
    deviceReadBlocked.value = false
    restoreCloudConfiguration()
    if (deviceReadBlocked.value) throw new Error('Cloud settings could not be read')
    const backup = readDeviceRecord(localStorage, JSON.parse(previous))
    validateBackupRecords(parseBackupFile(JSON.stringify(backup)))
    try {
      const cached: unknown = JSON.parse(localStorage.getItem('budgetyar-market-rates-v1') ?? 'null')
      if (isRecord(cached) && ['usd', 'gold18', 'silver'].every((key) => cached[key] === undefined
        || (typeof cached[key] === 'number' && Number.isFinite(cached[key]) && cached[key] > 0))
        && (cached.updatedAt === undefined || typeof cached.updatedAt === 'string')) marketRates.value = cached as GoalMarketRates
    } catch { /* A disposable rate cache must not block access to finance data. */ }
    applyBackupRecord(backup)
    const deleted = new Set(deletedDefaultRuleIds.value)
    const patterns = new Set(categorizationRules.value.map((rule) => rule.pattern).filter(Boolean))
    categorizationRules.value.push(...buildDefaultCategorizationRules().filter((rule) => !deleted.has(rule.id) && !patterns.has(rule.pattern)))
    const savedTheme = localStorage.getItem(THEME_STORAGE_KEY)
    if (savedTheme === 'light' || savedTheme === 'dark' || savedTheme === 'forest') themeMode.value = savedTheme
    deviceReadBlocked.value = false
  } catch {
    // Never remove or overwrite an unreadable record with application defaults.
    applyBackupRecord(JSON.parse(previous))
    deviceReadBlocked.value = true
    isModalOpen.value = false
    isMobileMenuOpen.value = false
    cloudReadyForAutoSync = false
    if (cloudAutoSyncTimer) clearTimeout(cloudAutoSyncTimer)
    deviceStorageError.value = true
  } finally {
    deviceLoading = false
  }
  if (!deviceReadBlocked.value) {
    persistDeviceSnapshot()
    persistCloudConfiguration()
  }
  return !deviceReadBlocked.value
}

async function exportDeviceRecovery() {
  try {
    await saveBlobToDevice(new Blob([rawDeviceRecovery()],
      { type: 'application/json;charset=utf-8' }), `budgetyar-device-recovery-${getExportDateStamp()}.json`, '‏فایل نجات آمادهٔ ذخیره شد؛ برای بررسی و بازیابی نگه دار.')
  } catch { pushToast('‏خواندن دادهٔ دستگاه ممکن نشد؛ دسترسی ذخیره‌سازی مرورگر را بررسی کن.') }
}

function rawDeviceRecovery() {
  const keys = [...Object.values(deviceFields), DEVICE_SCHEMA_KEY, DEVICE_JOURNAL_KEY, CLOUD_SETTINGS_STORAGE_KEY]
  const records = Object.fromEntries(keys.map((key) => [key, localStorage.getItem(key)]))
  return JSON.stringify({ app: 'budgetyar-device-recovery', version: 1, records }, null, 2)
}

async function commitBackupRecord(backup: Record<string, unknown>, extra: Array<[string, string | null]> = []) {
  const previous = buildBackupJson()
  const wasBlocked = deviceReadBlocked.value
  deviceLoading = true
  try {
    applyBackupRecord(backup)
    await nextTick()
    deviceLoading = false
    deviceReadBlocked.value = false
    if (!persistDeviceSnapshot(extra)) throw new Error('Device persistence failed')
  } catch (error) {
    deviceLoading = true
    applyBackupRecord(JSON.parse(previous))
    try { await nextTick() } catch { /* Durable recovery remains available. */ }
    deviceReadBlocked.value = wasBlocked
    deviceStorageError.value = wasBlocked || failedDeviceWrites.size > 0
    throw error
  } finally {
    deviceLoading = false
  }
}

function validateBackupRecords(backup: Record<string, unknown>) {
  if (backup.deletedDefaultRuleIds !== undefined && (!Array.isArray(backup.deletedDefaultRuleIds)
    || !backup.deletedDefaultRuleIds.every((id) => typeof id === 'string'))) throw new BackupImportError('‏سابقهٔ قوانین فایل معتبر نیست.')
  const restorers: Record<string, (value: unknown) => unknown[]> = {
    transactions: restoreTransactions, categories: restoreCategories, tags: restoreTags,
    budgets: restoreBudgets, installments: restoreInstallments, goals: restoreGoals,
    subscriptions: restoreSubscriptions, goalTransactions: restoreGoalTransactions,
    recurringItems: restoreRecurringItems, debts: restoreDebts, categorizationRules: restoreCategorizationRules,
  }
  for (const [key, restore] of Object.entries(restorers)) {
    if (Array.isArray(backup[key]) && restore(backup[key]).length !== backup[key].length) {
      throw new BackupImportError('‏فایل پشتیبان رکورد نامعتبر دارد؛ اطلاعات فعلی حفظ شد.')
    }
  }
  const savedCategories = backup.categories as Category[]
  if (!savedCategories.some((item) => item.key === 'other') || !savedCategories.every((item) =>
    typeof item.key === 'string' && typeof item.label === 'string' && typeof item.icon === 'string' && typeof item.color === 'string')) {
    throw new BackupImportError('‏دسته‌های فایل پشتیبان ناقص‌اند؛ اطلاعات فعلی حفظ شد.')
  }
  const validAmount = (value: unknown): value is number =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1e13
  if (!(backup.transactions as Transaction[]).every((item) => validAmount(item.amount) && parseJalaliInput(item.date))
    || !(backup.budgets as BudgetGoal[]).every((item) => validAmount(item.budget))
    || (backup.creditLimit !== undefined && !validAmount(backup.creditLimit))) {
    throw new BackupImportError('‏مبلغ یا تاریخ فایل پشتیبان معتبر نیست؛ اطلاعات فعلی حفظ شد.')
  }
  for (const item of backup.transactions as Transaction[]) {
    if ((item.tags !== undefined && (!Array.isArray(item.tags) || !item.tags.every((tag) => typeof tag === 'string')))
      || (item.categories !== undefined && (!Array.isArray(item.categories) || !item.categories.every((category) => typeof category === 'string')))
      || (item.paymentMethod !== undefined && item.paymentMethod !== 'cash' && item.paymentMethod !== 'credit')) {
      throw new BackupImportError('‏جزئیات تراکنش فایل معتبر نیست.')
    }
  }
  const moneyFields: Record<string, string[]> = {
    goals: ['targetAmount', 'savedAmount', 'plannedContribution'],
    recurringItems: ['amount'], debts: ['principalAmount', 'remainingAmount', 'minimumMonthlyPayment', 'extraMonthlyPayment'],
  }
  for (const [collection, fields] of Object.entries(moneyFields)) {
    for (const item of (backup[collection] ?? []) as Record<string, unknown>[]) {
      if (fields.some((field) => item[field] !== undefined && !validAmount(item[field]))) {
        throw new BackupImportError('‏مبلغ فایل پشتیبان معتبر نیست.')
      }
    }
  }
  for (const [collection, fields] of Object.entries({ goals: ['targetQuantity', 'inflationRate', 'coolingOffPeriod'],
    debts: ['interestRateAnnual', 'dueDay'], recurringItems: ['dueDay', 'reminderDaysBefore'],
    incomeSettings: ['historyMonths', 'fixedMonthlyIncome', 'manualBudgetBase', 'safetyBufferPercent',
      'badMonthReservePercent', 'essentialPercent', 'savingPercent', 'flexiblePercent'] })) {
    const records = collection === 'incomeSettings' ? [backup[collection] ?? {}] : backup[collection] ?? []
    for (const item of records as Record<string, unknown>[]) {
      if (fields.some((field) => item[field] !== undefined && (typeof item[field] !== 'number' || !Number.isFinite(item[field])))) {
        throw new BackupImportError('‏جزئیات عددی فایل پشتیبان معتبر نیست.')
      }
    }
  }
  if (Array.isArray(backup.installments) && !backup.installments.every((item: InstallmentPlan) =>
    validAmount(item.amount) && parseJalaliInput(item.startDate)
      && Number.isInteger(item.dueDay) && item.dueDay >= 1 && item.dueDay <= 31
      && Number.isInteger(item.totalCount) && item.totalCount > 0
      && Number.isInteger(item.paidCount) && item.paidCount >= 0 && item.paidCount <= item.totalCount
      && (item.paidIndexes === undefined || (Array.isArray(item.paidIndexes)
        && new Set(item.paidIndexes).size === item.paidIndexes.length
        && item.paidIndexes.every((index) => Number.isInteger(index) && index >= 0 && index < item.totalCount))))) {
    throw new BackupImportError('‏اطلاعات اقساط فایل پشتیبان معتبر نیست؛ اطلاعات فعلی حفظ شد.')
  }
  if (isRecord(backup.creditAdjustments)
    && Object.keys(restoreCreditAdjustments(backup.creditAdjustments)).length !== Object.keys(backup.creditAdjustments).length) {
    throw new BackupImportError('‏اطلاعات اصلاح اعتبار فایل پشتیبان معتبر نیست؛ اطلاعات فعلی حفظ شد.')
  }
}

type HistoryKind = 'delete' | 'amount-edit' | 'cloud-download'
interface LocalHistoryEntry {
  kind: HistoryKind
  title: string
  createdAt: string
  before: string
  after?: string
}

const localHistoryRevision = ref(0)
const MAX_LOCAL_HISTORY_BYTES = 512 * 1024

function localHistoryKey(accountId = cloudAccountId) {
  return `budgetyar-local-history-v1:${accountId || 'anonymous'}`
}

function localHistorySnapshot() {
  if (typeof localStorage === 'undefined' || deviceReadBlocked.value || deviceLoading) return ''
  const snapshot = JSON.parse(buildBackupJson()) as Record<string, unknown>
  delete snapshot.exportedAt
  delete snapshot.summary
  return JSON.stringify(snapshot)
}

function readLocalHistory() {
  try {
    const raw = localStorage.getItem(localHistoryKey()) ?? '[]'
    if (raw.length > MAX_LOCAL_HISTORY_BYTES) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item): item is LocalHistoryEntry => isRecord(item)
      && (item.kind === 'delete' || item.kind === 'amount-edit' || item.kind === 'cloud-download')
      && typeof item.title === 'string' && typeof item.createdAt === 'string' && Number.isFinite(Date.parse(item.createdAt)) && typeof item.before === 'string'
      && (item.after === undefined || typeof item.after === 'string'))
  } catch { return [] }
}

function recordLocalHistory(kind: HistoryKind, title: string, before: string) {
  if (!before) return
  const after = localHistorySnapshot()
  if (!after || before === after) return
  const [previous, ...older] = readLocalHistory()
  const entries: LocalHistoryEntry[] = [
    { kind, title: title.slice(0, 200), createdAt: new Date().toISOString(), before, after },
    ...(previous ? [{ ...previous, after: undefined }, ...older] : []),
  ].slice(0, 8)
  // Only the latest operation has an exact comparison point. Older entries are display-only.
  for (const entry of entries.slice(1)) entry.before = ''
  let serialized = JSON.stringify(entries)
  if (new TextEncoder().encode(serialized).byteLength > MAX_LOCAL_HISTORY_BYTES) {
    entries[0]!.before = ''
    delete entries[0]!.after
    serialized = JSON.stringify(entries)
  }
  if (persistDeviceSnapshot([[localHistoryKey(), serialized]])) localHistoryRevision.value += 1
  else persistDeviceSnapshot()
}

function getLocalHistory() {
  const snapshot = localHistorySnapshot()
  return readLocalHistory().map(({ kind, title, createdAt, before, after }, index) => ({
    kind, title, createdAt, canUndo: !index && Boolean(before && after && snapshot === after),
  }))
}

async function undoLocalHistory() {
  const accountId = cloudAccountId
  const [entry, ...older] = readLocalHistory()
  if (backupImportBusy.value || !entry?.before || !entry.after || entry.after !== localHistorySnapshot()) return false
  const confirmed = await confirmDialog.askConfirm({
    title: '‏بازگردانی آخرین تغییر',
    message: '‏وضعیت مالی دستگاه به قبل از این تغییر برگردد؟ همگام‌سازی خودکار خاموش می‌شود تا نسخهٔ ابری بی‌درنگ جایگزین نشود.',
    confirmText: '‏بازگردانی',
  })
  if (!confirmed || backupImportBusy.value || accountId !== cloudAccountId || entry.after !== localHistorySnapshot()
    || readLocalHistory()[0]?.createdAt !== entry.createdAt) return false
  backupImportBusy.value = true
  const syncWasReady = cloudReadyForAutoSync
  cloudReadyForAutoSync = false
  if (cloudAutoSyncTimer) clearTimeout(cloudAutoSyncTimer)
  try {
    await commitBackupRecord(parseBackupFile(entry.before), [
      [localHistoryKey(accountId), older.length ? JSON.stringify(older) : null],
      [CLOUD_SETTINGS_STORAGE_KEY, JSON.stringify({ version: cloudSnapshotVersion.value, storageMode: 'local', dirty: false, accountId })],
    ])
    storageMode.value = 'local'
    cloudDirty.value = false
    cloudLastSnapshotJson = buildCloudSnapshotJson()
    localHistoryRevision.value += 1
    pushToast('‏آخرین تغییر بازگردانده شد.', true)
    return true
  } catch {
    cloudReadyForAutoSync = syncWasReady
    pushToast('‏بازگردانی ذخیره نشد و دادهٔ فعلی حفظ شد.')
    return false
  } finally { backupImportBusy.value = false }
}

async function exportPreviousBackup() {
  try {
    const raw = localStorage.getItem(backupRecoveryKey(cloudAccountId))
    if (!raw) {
      pushToast('‏نسخه‌ای از قبلِ بازیابی برای این حساب وجود ندارد.')
      return
    }
    await saveBlobToDevice(new Blob([raw], { type: 'application/json;charset=utf-8' }),
      `budgetyar-before-import-${getExportDateStamp()}.json`, '‏نسخهٔ قبل از بازیابی آمادهٔ ذخیره شد.')
  } catch {
    pushToast('‏دریافت نسخهٔ قبل از بازیابی ناموفق بود.')
  }
}

async function deleteDeviceAccountData() {
  if (deviceReadBlocked.value || backupImportBusy.value) return
  const accountId = cloudAccountId
  const confirmed = await confirmDialog.askConfirm({
    title: '‏حذف اطلاعات این دستگاه',
    message: '‏اطلاعات مالی حساب فعلی و نسخهٔ قبل از بازیابی از این دستگاه حذف شوند؟ حساب و اطلاعات ابری حذف نمی‌شوند. ابتدا فایل پشتیبان بگیر؛ این حذف قابل بازگردانی نیست.',
    confirmText: '‏حذف از این دستگاه', cancelText: '‏انصراف', tone: 'danger',
  })
  if (!confirmed || cloudAccountId !== accountId) return
  backupImportBusy.value = true
  cloudReadyForAutoSync = false
  if (cloudAutoSyncTimer) clearTimeout(cloudAutoSyncTimer)
  try {
    await commitBackupRecord(emptyAccountSnapshot(), [
      [localAccountKey(accountId), null], [backupRecoveryKey(accountId), null], [localHistoryKey(accountId), null],
      [CLOUD_SETTINGS_STORAGE_KEY, JSON.stringify({ version: cloudSnapshotVersion.value, storageMode: 'local', dirty: false, accountId })],
    ])
    storageMode.value = 'local'
    cloudDirty.value = false
    cloudLastSnapshotJson = buildCloudSnapshotJson()
    localHistoryRevision.value += 1
    pushToast('‏اطلاعات حساب فعلی از این دستگاه حذف شد؛ نسخهٔ ابری تغییر نکرد.')
  } catch { pushToast('‏حذف اطلاعات دستگاه ناموفق بود؛ دادهٔ قبلی حفظ شد.') }
  finally { backupImportBusy.value = false }
}

async function importBackup(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file || backupImportBusy.value) return
  backupImportBusy.value = true

  try {
    if (file.size > MAX_BACKUP_BYTES) {
      throw new BackupImportError('‏حجم فایل پشتیبان باید حداکثر ۱۰ مگابایت باشد.')
    }
    const accountId = cloudAccountId
    const originalSnapshot = buildCloudSnapshotJson()
    const backup = parseBackupFile(await file.text())
    validateBackupRecords(backup)
    const transactionCount = toPersianNumber((backup.transactions as unknown[]).length)
    const budgetCount = toPersianNumber((backup.budgets as unknown[]).length)
    const installmentCount = toPersianNumber(Array.isArray(backup.installments) ? backup.installments.length : 0)
    const confirmed = await confirmDialog.askConfirm({
      title: '‏بازیابی اطلاعات',
      message: `‏فایل شامل ${transactionCount} تراکنش، ${budgetCount} بودجه و ${installmentCount} قسط است. همهٔ اطلاعات فعلی با فایل جایگزین می‌شوند؛ بخش‌های غایب فایل به حالت اولیه برمی‌گردند. نسخهٔ قبلی روی دستگاه می‌ماند. انتقال به ابر پس از بازیابی به انتخاب دوبارهٔ شما نیاز دارد. ادامه می‌دهید؟`,
      confirmText: '‏بازیابی و جایگزینی',
      cancelText: '‏انصراف',
      tone: 'warning',
    })
    if (!confirmed) return
    if (cloudAccountId !== accountId || buildCloudSnapshotJson() !== originalSnapshot) {
      throw new BackupImportError('‏حساب یا اطلاعات تغییر کرده است؛ فایل را دوباره انتخاب کنید.')
    }
    try {
      localStorage.setItem(backupRecoveryKey(accountId), deviceReadBlocked.value ? rawDeviceRecovery() : buildBackupJson())
      if (deviceReadBlocked.value) localStorage.removeItem(DEVICE_JOURNAL_KEY)
    } catch {
      throw new BackupImportError('‏ذخیرهٔ نسخهٔ قبلی ممکن نیست؛ بازیابی انجام نشد. فضای دستگاه و دسترسی ذخیره‌سازی را بررسی کنید.')
    }
    try {
      await commitBackupRecord(backup, [[CLOUD_SETTINGS_STORAGE_KEY, JSON.stringify({
        version: cloudSnapshotVersion.value, storageMode: 'local', dirty: false, accountId,
      })]])
      storageMode.value = 'local'
      cloudReadyForAutoSync = false
      cloudDirty.value = false
      cloudLastSnapshotJson = buildCloudSnapshotJson()
    } catch {
      throw new BackupImportError('‏اعمال یا ذخیرهٔ اطلاعات ناموفق بود؛ نسخهٔ قبلی از بخش پشتیبان‌گیری قابل دریافت است.')
    }
    pushToast('‏اطلاعات فایل پشتیبان وارد شد ✅')
  } catch (error) {
    pushToast(error instanceof BackupImportError ? error.message : '‏خواندن پشتیبان ناموفق بود.')
  } finally {
    backupImportBusy.value = false
    input.value = ''
  }
}

function createExportFile(format: ExportFormat) {
  const stamp = getExportDateStamp()

  if (format === 'CSV') {
    return {
      blob: new Blob([buildCsvReport()], { type: 'text/csv;charset=utf-8' }),
      filename: `budgetyar-report-${stamp}.csv`,
      message: 'فایل CSV آماده ذخیره شد ✅',
    }
  }

  if (format === 'Excel') {
    return {
      blob: new Blob([buildExcelReport()], { type: 'application/vnd.ms-excel;charset=utf-8' }),
      filename: `budgetyar-report-${stamp}.xls`,
      message: 'فایل Excel آماده ذخیره شد ✅',
    }
  }

  if (format === 'PDF') {
    return {
      blob: new Blob([buildExcelReport()], { type: 'text/html;charset=utf-8' }),
      filename: `budgetyar-printable-report-${stamp}.html`,
      message: 'نسخه قابل چاپ ذخیره شد؛ برای PDF از گزینه Print استفاده کنید ✅',
    }
  }

  return {
    blob: new Blob([buildBackupJson()], { type: 'application/json;charset=utf-8' }),
    filename: `budgetyar-backup-${stamp}.json`,
    message: 'بکاپ جیب‌طلا آماده ذخیره شد ✅',
  }
}

async function saveBlobToDevice(blob: Blob, filename: string, successMessage: string) {
  const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' })
  const shareNavigator = navigator as FileShareNavigator

  if (shareNavigator.canShare?.({ files: [file] }) && shareNavigator.share) {
    try {
      await shareNavigator.share({
        files: [file],
        title: filename,
        text: 'خروجی جیب‌طلا',
      })
      pushToast(successMessage)
      return
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        pushToast('ذخیره فایل لغو شد')
        return
      }
    }
  }

  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  link.remove()

  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  pushToast(successMessage)
}

async function exportReport(format: ExportFormat) {
  const exportFile = createExportFile(format)
  await saveBlobToDevice(exportFile.blob, exportFile.filename, exportFile.message)
}

async function installApp() {
  if (isStandalone.value) {
    pushToast('برنامه نصب شده است ✅')
    return
  }

  if (!installPrompt.value) {
    pushToast('از منوی مرورگر گزینه Add to Home Screen را بزنید')
    return
  }

  const promptEvent = installPrompt.value
  await promptEvent.prompt()
  const choice = await promptEvent.userChoice
  installPrompt.value = null

  pushToast(choice.outcome === 'accepted' ? 'برنامه نصب شد ✅' : 'نصب لغو شد')
}

function pushToast(text: string, requiresDeviceSave = false) {
  if (requiresDeviceSave) {
    void nextTick(() => {
      if (!deviceStorageError.value) appendToast(text)
    })
    return
  }
  appendToast(text)
}

function appendToast(text: string) {
  const id = Date.now()
  toasts.value.push({ id, text })
  window.setTimeout(() => {
    toasts.value = toasts.value.filter((toast) => toast.id !== id)
  }, 2800)
}

function baseChartOptions(): ChartOptions {
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    resizeDelay: 160,
    devicePixelRatio: isMobileViewport.value ? 1 : undefined,
    locale: 'fa-IR',
    plugins: {
      legend: {
        display: false,
        rtl: true,
        labels: {
          color: chartTextColor(),
          font: { family: chartFontFamily },
        },
      },
      tooltip: {
        rtl: true,
        textDirection: 'rtl',
        backgroundColor: chartTooltipBackground(),
        borderColor: 'rgba(255, 255, 255, .12)',
        borderWidth: 1,
        bodyColor: chartTooltipBodyColor(),
        titleColor: chartTextColor(),
        bodyFont: { family: chartFontFamily },
        titleFont: { family: chartFontFamily },
        padding: 12,
      },
    },
  }
}

function doughnutOptions(): ChartOptions<'doughnut'> {
  return {
    ...baseChartOptions(),
    cutout: '64%',
    plugins: {
      ...baseChartOptions().plugins,
      tooltip: {
        ...baseChartOptions().plugins?.tooltip,
        callbacks: {
          label: (context: TooltipItem<'doughnut'>) => {
            const value = Number(context.raw ?? 0)
            const percent = hasExpenseData.value ? Math.round((value / Math.max(totalExpense.value, 1)) * 100) : 0

            return hasExpenseData.value ? `${context.label}: ${formatCompact(value)} (${toPersianNumber(percent)}٪)` : 'هنوز هزینه‌ای ثبت نشده است'
          },
        },
      },
    },
  }
}

function doughnutDatasetOptions(emptyLabel = 'هنوز داده‌ای ثبت نشده است'): ChartOptions<'doughnut'> {
  return {
    ...baseChartOptions(),
    cutout: '64%',
    plugins: {
      ...baseChartOptions().plugins,
      tooltip: {
        ...baseChartOptions().plugins?.tooltip,
        callbacks: {
          label: (context: TooltipItem<'doughnut'>) => {
            const dataset = context.dataset.data.map((item) => Number(item) || 0)
            const total = dataset.reduce((sum, item) => sum + item, 0)
            const value = Number(context.raw ?? 0)
            const percent = total ? Math.round((value / total) * 100) : 0

            return total ? `${context.label}: ${formatCompact(value)} (${toPersianNumber(percent)}٪)` : emptyLabel
          },
        },
      },
    },
  }
}

function barOptions(): ChartOptions<'bar'> {
  return {
    ...baseChartOptions(),
    indexAxis: 'y',
    scales: {
      x: {
        beginAtZero: true,
        grid: { color: chartGridColor() },
        ticks: {
          color: chartMutedColor(),
          font: { family: chartFontFamily },
          callback: (value) => formatCompact(Number(value)),
        },
      },
      y: {
        grid: { display: false },
        ticks: {
          color: chartTextColor(),
          font: { family: chartFontFamily },
        },
      },
    },
  }
}

function lineOptions(): ChartOptions<'line'> {
  return {
    ...baseChartOptions(),
    elements: {
      point: {
        radius: isMobileViewport.value ? 0 : 2,
        hitRadius: 8,
      },
      line: {
        tension: 0.32,
      },
    },
    plugins: {
      ...baseChartOptions().plugins,
      legend: {
        display: true,
        rtl: true,
        position: 'bottom',
        labels: {
          color: chartTextColor(),
          boxWidth: 10,
          boxHeight: 10,
          usePointStyle: true,
          font: { family: chartFontFamily },
        },
      },
    },
    scales: {
      x: {
        grid: { color: chartGridColor() },
        ticks: {
          color: chartMutedColor(),
          font: { family: chartFontFamily },
        },
      },
      y: {
        beginAtZero: true,
        grid: { color: chartGridColor() },
        ticks: {
          color: chartMutedColor(),
          font: { family: chartFontFamily },
          callback: (value) => formatCompact(Number(value)),
        },
      },
    },
  }
}

function polarAreaOptions(): ChartOptions<'polarArea'> {
  return {
    ...baseChartOptions(),
    scales: {
      r: {
        grid: { color: chartGridColor() },
        ticks: {
          backdropColor: 'transparent',
          color: chartMutedColor(),
          font: { family: chartFontFamily },
          callback: (value) => formatCompact(Number(value)),
        },
        pointLabels: {
          color: chartTextColor(),
          font: { family: chartFontFamily },
        },
      },
    },
    plugins: {
      ...baseChartOptions().plugins,
      tooltip: {
        ...baseChartOptions().plugins?.tooltip,
        callbacks: {
          label: (context: TooltipItem<'polarArea'>) => {
            const value = Number(context.raw ?? 0)
            const percent = hasExpenseData.value ? Math.round((value / Math.max(totalExpense.value, 1)) * 100) : 0

            return hasExpenseData.value ? `${context.label}: ${formatCompact(value)} (${toPersianNumber(percent)}٪)` : 'هنوز هزینه‌ای ثبت نشده است'
          },
        },
      },
    },
  }
}

function stackedBudgetOptions(): ChartOptions<'bar'> {
  return {
    ...baseChartOptions(),
    indexAxis: 'y',
    plugins: {
      ...baseChartOptions().plugins,
      legend: {
        display: true,
        rtl: true,
        position: 'bottom',
        labels: {
          color: chartTextColor(),
          boxWidth: 10,
          boxHeight: 10,
          font: { family: chartFontFamily },
        },
      },
    },
    scales: {
      x: {
        stacked: true,
        beginAtZero: true,
        grid: { color: chartGridColor() },
        ticks: {
          color: chartMutedColor(),
          font: { family: chartFontFamily },
          callback: (value) => formatCompact(Number(value)),
        },
      },
      y: {
        stacked: true,
        grid: { display: false },
        ticks: {
          color: chartTextColor(),
          font: { family: chartFontFamily },
        },
      },
    },
  }
}

function cashFlowOptions(): ChartOptions<'bar'> {
  return {
    ...baseChartOptions(),
    scales: {
      x: {
        grid: { display: false },
        ticks: {
          color: chartTextColor(),
          font: { family: chartFontFamily },
        },
      },
      y: {
        beginAtZero: true,
        grid: { color: chartGridColor() },
        ticks: {
          color: chartMutedColor(),
          font: { family: chartFontFamily },
          callback: (value) => formatCompact(Number(value)),
        },
      },
    },
  }
}

function createCharts() {
  if (!expenseShareChart.value && expenseShareCanvas.value) {
    expenseShareChart.value = new Chart(expenseShareCanvas.value, {
      type: 'doughnut',
      data: expenseShareChartData.value,
      options: doughnutOptions(),
    })
  }

  if (!categoryBarChart.value && categoryBarCanvas.value) {
    categoryBarChart.value = new Chart(categoryBarCanvas.value, {
      type: 'bar',
      data: categoryBarChartData.value,
      options: barOptions(),
    })
  }

  if (!trendLineChart.value && trendLineCanvas.value) {
    trendLineChart.value = new Chart(trendLineCanvas.value, {
      type: 'line',
      data: trendLineChartData.value,
      options: lineOptions(),
    })
  }

  if (!statsExpenseMixChart.value && statsExpenseMixCanvas.value) {
    statsExpenseMixChart.value = new Chart(statsExpenseMixCanvas.value, {
      type: 'polarArea',
      data: statsExpenseMixChartData.value,
      options: polarAreaOptions(),
    })
  }

  if (!statsBudgetUsageChart.value && statsBudgetUsageCanvas.value) {
    statsBudgetUsageChart.value = new Chart(statsBudgetUsageCanvas.value, {
      type: 'bar',
      data: statsBudgetUsageChartData.value,
      options: stackedBudgetOptions(),
    })
  }

  if (!statsDailyExpenseChart.value && statsDailyExpenseCanvas.value) {
    statsDailyExpenseChart.value = new Chart(statsDailyExpenseCanvas.value, {
      type: 'line',
      data: statsDailyExpenseChartData.value,
      options: lineOptions(),
    })
  }

  if (!statsWeeklyFlowChart.value && statsWeeklyFlowCanvas.value) {
    statsWeeklyFlowChart.value = new Chart(statsWeeklyFlowCanvas.value, {
      type: 'bar',
      data: statsWeeklyFlowChartData.value,
      options: cashFlowOptions(),
    })
  }

  if (!statsCashFlowChart.value && statsCashFlowCanvas.value) {
    statsCashFlowChart.value = new Chart(statsCashFlowCanvas.value, {
      type: 'bar',
      data: statsCashFlowChartData.value,
      options: cashFlowOptions(),
    })
  }

  if (!statsEssentialChart.value && statsEssentialCanvas.value) {
    statsEssentialChart.value = new Chart(statsEssentialCanvas.value, {
      type: 'doughnut',
      data: statsEssentialChartData.value,
      options: doughnutOptions(),
    })
  }

  if (!statsPaymentMethodChart.value && statsPaymentMethodCanvas.value) {
    statsPaymentMethodChart.value = new Chart(statsPaymentMethodCanvas.value, {
      type: 'bar',
      data: statsPaymentMethodChartData.value,
      options: cashFlowOptions(),
    })
  }

  if (!statsMonthlyTrendChart.value && statsMonthlyTrendCanvas.value) {
    statsMonthlyTrendChart.value = new Chart(statsMonthlyTrendCanvas.value, {
      type: 'line',
      data: statsMonthlyTrendChartData.value,
      options: lineOptions(),
    })
  }

  if (!statsCommitmentChart.value && statsCommitmentCanvas.value) {
    statsCommitmentChart.value = new Chart(statsCommitmentCanvas.value, {
      type: 'doughnut',
      data: statsCommitmentChartData.value,
      options: doughnutDatasetOptions('هنوز تعهدی ثبت نشده است'),
    })
  }
}

function syncCharts() {
  // Each page owns its canvas refs. Create/update only the charts whose
  // canvases are currently mounted; section labels may change independently
  // from the chart lifecycle.
  if (statsBudgetUsageChart.value && !statsBudgetUsageCanvas.value) {
    statsBudgetUsageChart.value.destroy()
    statsBudgetUsageChart.value = null
  }

  createCharts()

  if (expenseShareChart.value) {
    expenseShareChart.value.data = expenseShareChartData.value
    expenseShareChart.value.update('none')
  }

  if (categoryBarChart.value) {
    categoryBarChart.value.data = categoryBarChartData.value
    categoryBarChart.value.update('none')
  }

  if (trendLineChart.value) {
    trendLineChart.value.data = trendLineChartData.value
    trendLineChart.value.update('none')
  }

  if (statsExpenseMixChart.value) {
    statsExpenseMixChart.value.data = statsExpenseMixChartData.value
    statsExpenseMixChart.value.update('none')
  }

  if (statsBudgetUsageChart.value) {
    statsBudgetUsageChart.value.data = statsBudgetUsageChartData.value
    statsBudgetUsageChart.value.update('none')
  }

  if (statsDailyExpenseChart.value) {
    statsDailyExpenseChart.value.data = statsDailyExpenseChartData.value
    statsDailyExpenseChart.value.update('none')
  }

  if (statsWeeklyFlowChart.value) {
    statsWeeklyFlowChart.value.data = statsWeeklyFlowChartData.value
    statsWeeklyFlowChart.value.update('none')
  }

  if (statsCashFlowChart.value) {
    statsCashFlowChart.value.data = statsCashFlowChartData.value
    statsCashFlowChart.value.update('none')
  }

  if (statsEssentialChart.value) {
    statsEssentialChart.value.data = statsEssentialChartData.value
    statsEssentialChart.value.update('none')
  }

  if (statsPaymentMethodChart.value) {
    statsPaymentMethodChart.value.data = statsPaymentMethodChartData.value
    statsPaymentMethodChart.value.update('none')
  }

  if (statsMonthlyTrendChart.value) {
    statsMonthlyTrendChart.value.data = statsMonthlyTrendChartData.value
    statsMonthlyTrendChart.value.update('none')
  }

  if (statsCommitmentChart.value) {
    statsCommitmentChart.value.data = statsCommitmentChartData.value
    statsCommitmentChart.value.update('none')
  }
}

function scheduleChartSync() {
  if (typeof window === 'undefined') return

  if (chartSyncFrame !== null) {
    window.cancelAnimationFrame(chartSyncFrame)
  }

  chartSyncFrame = window.requestAnimationFrame(() => {
    chartSyncFrame = null
    syncCharts()
  })
}

function destroyCharts() {
  if (chartSyncFrame !== null && typeof window !== 'undefined') {
    window.cancelAnimationFrame(chartSyncFrame)
    chartSyncFrame = null
  }

  expenseShareChart.value?.destroy()
  categoryBarChart.value?.destroy()
  trendLineChart.value?.destroy()
  statsExpenseMixChart.value?.destroy()
  statsBudgetUsageChart.value?.destroy()
  statsDailyExpenseChart.value?.destroy()
  statsWeeklyFlowChart.value?.destroy()
  statsCashFlowChart.value?.destroy()
  statsEssentialChart.value?.destroy()
  statsPaymentMethodChart.value?.destroy()
  statsMonthlyTrendChart.value?.destroy()
  statsCommitmentChart.value?.destroy()
  expenseShareChart.value = null
  categoryBarChart.value = null
  trendLineChart.value = null
  statsExpenseMixChart.value = null
  statsBudgetUsageChart.value = null
  statsDailyExpenseChart.value = null
  statsWeeklyFlowChart.value = null
  statsCashFlowChart.value = null
  statsEssentialChart.value = null
  statsPaymentMethodChart.value = null
  statsMonthlyTrendChart.value = null
  statsCommitmentChart.value = null
}

function bindMobileViewport() {
  if (typeof window === 'undefined') return

  mobileViewportQuery = window.matchMedia('(max-width: 760px)')
  isMobileViewport.value = mobileViewportQuery.matches
  mobileViewportListener = (event) => {
    isMobileViewport.value = event.matches
    destroyCharts()
    scheduleChartSync()
  }
  mobileViewportQuery.addEventListener('change', mobileViewportListener)
}

function unbindMobileViewport() {
  if (mobileViewportQuery && mobileViewportListener) {
    mobileViewportQuery.removeEventListener('change', mobileViewportListener)
  }

  mobileViewportQuery = null
  mobileViewportListener = null
}

function canEditPrivateAmount() {
  if (!usePrivacy().amountsHidden.value) return true
  pushToast('‏برای تغییر مبلغ، ابتدا نمایش مبلغ‌ها را فعال کن.')
  return false
}

export function useBudgetyar() {
  return {
    subscriptions, saveSubscription, deleteSubscription,
    activeSection, isMobileMenuOpen, isMobileViewport, navItems, months, years, today, todayKey, currentMonthYear, currentJalaliDate, currentMonthLength,
    categories, transactions, budgets, installments, goals, goalTransactions, recurringItems, debts, categorizationRules, incomeSettings, creditLimit, creditAdjustments, cashFlowMode, themeMode, cashflowForecastPeriod, selectedDebtStrategy, marketRates, marketRatesLoading, marketRatesError,
    cloudAuthStatus, cloudAuthMessage, cloudSnapshotVersion, cloudSyncStatus, cloudSyncMessage, storageMode, cloudDirty, cloudConflict, canLoadDevelopmentData, loadDevelopmentData,
    query, selectedMonth, selectedYear, selectedCategory, selectedType, dateRange, pickerDateRange,
    isModalOpen, formType, form, formAmountInWords, formDatePickerValue, editingId, toasts,
    deviceStorageError, deviceReadBlocked, retryDeviceStorage, loadDeviceData, exportDeviceRecovery, deleteDeviceAccountData,
    categoryForm, installmentForm, editingInstallmentId, installmentAmountInWords, installmentStartDatePickerValue,
    goalForm, editingGoalId, goalTargetAmountInWords, goalSavedAmountInWords, goalTargetDatePickerValue,
    recurringForm, editingRecurringItemId, recurringAmountInWords, recurringStartDatePickerValue, recurringEndDatePickerValue,
    purchaseForm, purchaseAmountInWords, purchaseDatePickerValue, purchaseDecision,
    debtForm, editingDebtId, debtPrincipalAmountInWords, debtRemainingAmountInWords, debtMinimumPaymentInWords, debtStartDatePickerValue, debtTargetPayoffDatePickerValue,
    categorizationRuleForm, editingCategorizationRuleId, ruleMinAmountInWords, ruleMaxAmountInWords,
    installPrompt, isStandalone, isAndroidNative, isNotificationsLoading, bankApps, bankSuggestions, selectedBankPackage, bankNotificationStatus,
    expenseShareCanvas, categoryBarCanvas, trendLineCanvas, statsExpenseMixCanvas, statsBudgetUsageCanvas, statsDailyExpenseCanvas, statsWeeklyFlowCanvas, statsCashFlowCanvas, statsEssentialCanvas, statsPaymentMethodCanvas, statsMonthlyTrendCanvas, statsCommitmentCanvas,
    currentMonthTransactions, currentWeekTransactions, expenseTransactions, incomeTransactions, weeklyExpenseTransactions, weeklyIncomeTransactions,
    totalIncome, totalExpense, monthlySavings, creditMonths, outstandingCreditMonths, overdueCreditExpense, unappliedCreditPayments, creditExpense, creditRemaining, cashExpense, cashBeforeCreditPayment, balanceAfterCreditPayment, balanceAfterCommitments,
    loanedExpense, essentialExpense, nonEssentialExpense, weeklyIncome, weeklyExpense, weeklyCreditExpense, weeklyBalance, totalBudget, weeklyBudgetAllowance, balance, budgetUsage, savingsPercent,
    categoryTotals, weeklyCategoryBudgets, weeklyBudgetAnalysis, sortedCategoryTotals, visibleCategoryTotals, safeMaxCategory, highestExpense, lowestExpense, todayExpense, todayIncome, averageDailyExpense, latestExpenses, latestLoans,
    installmentSummaries, installmentMonthlySchedule, activeInstallmentSummaries, overdueInstallments, upcomingInstallments, dueInstallmentsThisMonth, monthlyInstallmentDue, commitmentInstallmentDue, balanceDeductionBreakdown,
    activeGoals, archivedGoals, totalGoalsTarget, totalGoalsSaved, totalGoalsRemaining, nearestGoal,
    activeRecurringItems, recurringSummaries, upcomingRecurringItems, dueRecurringItems, overdueRecurringItems, upcomingExpenseItems, monthlyRecurringIncomeTotal, monthlyRecurringExpenseTotal, monthlySubscriptionsTotal, annualSubscriptionsTotal, subscriptionSummaries, generalRecurringSummaries, activeSubscriptionSummaries, nearDueSubscriptions,
    cashflowForecastDays, projectedEndOfMonthBalance, lowestProjectedBalance, cashflowRiskLevel, cashflowWarnings, safeDailySpend, safeWeeklySpend,
    activeDebts, monthlyDebtPayments, totalDebtRemaining, totalMinimumDebtPayments, totalExtraDebtPayments, snowballDebtPlan, avalancheDebtPlan, selectedDebtPayoffPlan, recommendedDebtStrategy, debtFreedomDate, estimatedInterestSavings, nextDebtDue,
    activeCategorizationRules, suggestedCategorizationRules,
    recentMonthlyIncome, averageMonthlyIncome, lowestRecentMonthlyIncome, highestRecentMonthlyIncome, incomeVolatilityPercent, recommendedBudgetBase, recommendedEssentialBudget, recommendedSavingBudget, recommendedFlexibleBudget, badMonthReserveSuggestion, irregularIncomeWarnings,
    financialHealthScore, financialHealthLevel, financialHealthSuggestions, financialHealthWarnings, financialHealthStrengths,
    filteredTransactions, dailyTrend, hasExpenseData, expenseShareChartData, categoryBarChartData, trendLineChartData, dailyExpensePoints, weeklyFlowPoints, budgetAnalysisItems, monthlyTrendPoints, hasMonthlyTrendData, commitmentTotal, flexibleAfterCommitments, statsExpenseMixChartData, statsBudgetUsageChartData, statsDailyExpenseChartData, statsWeeklyFlowChartData, statsCashFlowChartData, statsEssentialChartData, statsPaymentMethodChartData, statsMonthlyTrendChartData, statsCommitmentChartData,
    summaryLines, insights, dashboardCards, widgets, statsItems,
    getCategory, normalizeDigits, normalizeJalaliDate, getJalaliInputDay, getTrendDays, getPreviousMonthPrefix, addJalaliMonths, getInstallmentDueDate, getInstallmentStatus, getInstallmentStatusLabel, getCurrentWeekRange, getWeekdayLabel, getJalaliMonthPrefix, getCurrentJalaliDate, formatJalaliInputDate, formatDisplayJalaliDate, jalaliInputToIso, isoToJalaliInput, toPersianNumber, parseMoneyInput, formatMoneyInput, progressPercent, getChangePercent, formatPercentHint, formatChangeSentence, getRiskLabel, getFinancialHealthLevelLabel,
    formatMoney: privateFormatter(formatMoney), formatCompact: privateFormatter(formatCompact), formatMoneyWords: privateFormatter(formatMoneyWords),
    getTransactionCategories, getTransactionSubCategories, toggleSubCategory, addTag, deleteTag,
    tags, getTag, resetBudgetAmounts,
    selectSection, openModal, importStatementEntries, openSharedReceipt, editTransaction, saveTransaction, removeTransaction, refreshBankNotifications, openNotificationAccessSettings, updateSelectedBankPackage, acceptBankSuggestion, getBankSuggestionMatches, dismissBankSuggestion, formatSuggestionDate, updateMoneyInput, updateCreditLimit, recordCreditPayment, ignoreCreditMonth, restoreIgnoredCredit, updateBudget, addCategory, renameCategory, deleteCategory, addInstallmentPlan, editInstallmentPlan, cancelInstallmentEdit, payInstallment, requestInstallmentPayment, undoInstallmentPayment, removeInstallmentPlan,
    addGoal, editGoal, updateGoal, deleteGoal, archiveGoal, pauseGoal, resumeGoal, addGoalContribution, withdrawFromGoal, getGoalProgress, getGoalRemainingAmount, getGoalSuggestedMonthlySaving, getGoalSuggestedWeeklySaving, getGoalUnitLabel, getGoalTransactionTypeLabel, getGoalEstimatedValue, getGoalTrackingModeLabel, getGoalHealthLabel, getGoalScenario, getGoalTransactions, getGoalSummary, getGoalSavedValue, getGoalTargetValue,
    formatGoalAmount: privateFormatter(formatGoalAmount), formatGoalTrackedAmount: privateFormatter(formatGoalTrackedAmount),
    addRecurringItem, editRecurringItem, updateRecurringItem, deleteRecurringItem, toggleRecurringItem, getRecurringNextDueDate, markRecurringItemPaid, skipRecurringOccurrence, createTransactionFromRecurringItem, getRecurringStatusLabel, createPurchaseTransaction, setThemeMode, refreshMarketRates, getDaysUntilDue, resetRecurringForm,
    addDebt, editDebt, updateDebt, deleteDebt, toggleDebt, recordDebtPayment, calculateDebtPayoffPlan,
    addCategorizationRule, editCategorizationRule, updateCategorizationRule, deleteCategorizationRule, toggleCategorizationRule, matchTransactionCategoryRule, applyCategorizationRulesToTransaction, applyCategorizationRulesToAllTransactions, suggestCategorizationRules, acceptSuggestedCategorizationRule, bulkUpdateTransactionCategory,
    updateIncomeSettings, applyRecommendedBudgetPlan,
    getTransactionCategoryLabel, getPaymentMethodLabel, getNecessityLabel, buildCsvReport, buildExcelReport, buildBackupJson, importBackup, backupImportBusy, getLocalHistory, undoLocalHistory, localHistoryRevision, exportPreviousBackup, createExportFile, saveBlobToDevice, exportReport, installApp, pushToast,
    setStorageMode, checkCloudSession, testCloudConnection, uploadCloudSnapshot, migrateLocalDataToCloud, downloadCloudSnapshot,
    askConfirm: confirmDialog.askConfirm, executeWithConfirm: confirmDialog.executeWithConfirm, confirmDialog,
    createCharts, syncCharts, scheduleChartSync, destroyCharts,
  }
}

let budgetyarStarted = false
let calendarRefreshTimer: ReturnType<typeof setTimeout> | null = null

function refreshCurrentCalendar() {
  const nextDate = getCurrentJalaliDate()
  const oldDateKey = todayKey.value
  const nextDateKey = formatJalaliInputDate(nextDate)
  if (nextDateKey === oldDateKey) return

  const wasViewingCurrentMonth = selectedMonth.value === months[currentJalaliDate.month - 1]
    && selectedYear.value === toPersianNumber(currentJalaliDate.year)
  if (!isModalOpen.value && form.date === oldDateKey) form.date = nextDateKey
  Object.assign(currentJalaliDate, nextDate)
  if (wasViewingCurrentMonth) {
    selectedMonth.value = months[nextDate.month - 1]
    selectedYear.value = toPersianNumber(nextDate.year)
  }
}

function scheduleCalendarRefresh() {
  if (calendarRefreshTimer) clearTimeout(calendarRefreshTimer)
  const midnight = new Date()
  midnight.setHours(24, 0, 0, 0)
  calendarRefreshTimer = setTimeout(() => {
    refreshCurrentCalendar()
    scheduleCalendarRefresh()
  }, Math.max(1000, midnight.getTime() - Date.now() + 100))
}

function refreshCalendarOnVisibilityChange() {
  if (document.visibilityState !== 'visible') return
  refreshCurrentCalendar()
  scheduleCalendarRefresh()
  if (isAndroidNative.value) void refreshBankNotifications()
}

function restoreTags(value: unknown): Tag[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is Tag =>
    isRecord(item) && typeof item.key === 'string' && item.key.startsWith('tag-') &&
    typeof item.label === 'string' && typeof item.icon === 'string' && typeof item.color === 'string')
}

function migrateLegacyTags() {
  const legacy = new Map<string, Tag>()
  transactions.value = transactions.value.map((item) => {
    if (item.type !== 'expense') return item
    const secondary = getTransactionSubCategories(item)
    if (!secondary.length) return item
    const migrated = secondary.flatMap((key) => {
      const category = categories.value.find((entry) => entry.key === key)
      if (!category) return []
      const tagKey = `tag-legacy-${key}`
      legacy.set(tagKey, { ...category, key: tagKey })
      return [tagKey]
    })
    return { ...item, categories: item.category ? [item.category] : undefined,
      tags: [...new Set([...(item.tags ?? []), ...migrated])] }
  })
  if (legacy.size) {
    const existing = new Set(tags.value.map((tag) => tag.key))
    tags.value = [...tags.value, ...[...legacy.values()].filter((tag) => !existing.has(tag.key))]
  }
  return legacy.size > 0
}

function pruneLegacyTagCategories() {
  const removable = new Set(tags.value
    .filter((tag) => tag.key.startsWith('tag-legacy-custom-'))
    .map((tag) => tag.key.slice('tag-legacy-'.length))
    .filter((key) =>
      !transactions.value.some((item) => item.category === key) &&
      !installments.value.some((item) => item.category === key) &&
      !goals.value.some((item) => item.categoryId === key) &&
      !recurringItems.value.some((item) => item.categoryId === key) &&
      !categorizationRules.value.some((item) => item.categoryId === key) &&
      !budgets.value.some((item) => item.category === key && item.budget > 0)))
  if (!removable.size) return false
  categories.value = categories.value.filter((item) => !removable.has(item.key))
  budgets.value = budgets.value.filter((item) => !removable.has(item.category))
  return true
}

const canLoadDevelopmentData = computed(() => import.meta.env.DEV && storageMode.value === 'local'
  && !transactions.value.length && !installments.value.length && !recurringItems.value.length
  && !subscriptions.value.length && !goals.value.length && !debts.value.length)

function loadDevelopmentData() {
  if (!canLoadDevelopmentData.value) return

  const monthDay = (daysAgo: number) => formatJalaliInputDate({
    ...currentJalaliDate,
    day: Math.max(1, currentJalaliDate.day - daysAgo),
  })
  const previousMonthDate = formatJalaliInputDate(addJalaliDays({
    ...currentJalaliDate,
    day: 1,
  }, -1))

  transactions.value = [
    { id: -1, type: 'income', title: 'حقوق آزمایشی', amount: 45000000, date: monthDay(7), category: 'other', paymentMethod: 'cash' },
    { id: -2, type: 'expense', title: 'اجاره آزمایشی', amount: 16000000, date: monthDay(5), category: 'rent', paymentMethod: 'cash', isEssential: true },
    { id: -3, type: 'expense', title: 'خرید خوراک آزمایشی', amount: 1250000, date: monthDay(2), category: 'food', paymentMethod: 'cash', isEssential: true },
    { id: -4, type: 'expense', title: 'رفت‌وآمد آزمایشی', amount: 380000, date: monthDay(1), category: 'transport', paymentMethod: 'credit' },
    { id: -5, type: 'expense', title: 'تفریح آزمایشی', amount: 720000, date: monthDay(0), category: 'fun', paymentMethod: 'cash' },
    { id: -6, type: 'income', title: 'درآمد ماه قبل آزمایشی', amount: 42000000, date: previousMonthDate, category: 'other', paymentMethod: 'cash' },
    { id: -7, type: 'expense', title: 'قبض اینترنت آزمایشی', amount: 450000, date: monthDay(3), category: 'bills', paymentMethod: 'cash', isEssential: true },
    { id: -8, type: 'expense', title: 'خرید پوشاک آزمایشی', amount: 1800000, date: monthDay(4), category: 'clothes', paymentMethod: 'cash', isEssential: false },
    { id: -9, type: 'expense', title: 'خرید ماه قبل آزمایشی', amount: 950000, date: previousMonthDate, category: 'food', paymentMethod: 'cash' },
  ]
  installments.value = [{
    id: -1,
    title: 'قسط آزمایشی لپ‌تاپ',
    amount: 2400000,
    category: 'shopping',
    startDate: monthDay(currentJalaliDate.day - 1),
    dueDay: 15,
    totalCount: 6,
    paidCount: 0,
    paymentMethod: 'cash',
  }]
  const nextPaymentDate = formatJalaliInputDate(addJalaliDays(currentJalaliDate, 3))
  recurringItems.value = [{
    id: 'dev-recurring-internet',
    title: 'اشتراک اینترنت آزمایشی',
    type: 'expense',
    amount: 850000,
    categoryId: 'bills',
    frequency: 'monthly',
    startDate: nextPaymentDate,
    dueDay: Number(nextPaymentDate.slice(-2)),
    paymentMethod: 'cash',
    isSubscription: true,
    isActive: true,
    reminderDaysBefore: 5,
    createdAt: todayKey.value,
    updatedAt: todayKey.value,
  }]
}

export function startBudgetyar() {
  if (budgetyarStarted) return
  budgetyarStarted = true
  onMounted(() => {
    refreshCurrentCalendar()
    scheduleCalendarRefresh()
    document.addEventListener('visibilitychange', refreshCalendarOnVisibilityChange)
    bindMobileViewport()
    window.addEventListener('budgetyar-account-changed', handleAccountChanged)
    window.addEventListener('storage', handleDeviceStorageChanged)
    isStandalone.value = window.matchMedia('(display-mode: standalone)').matches || (window.navigator as Navigator & { standalone?: boolean }).standalone === true
    isAndroidNative.value = Capacitor.getPlatform() === 'android'
  
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault()
      installPrompt.value = event as InstallPromptEvent
    })
  
    window.addEventListener('appinstalled', () => {
      isStandalone.value = true
      installPrompt.value = null
      pushToast('جیب‌طلا نصب شد ✅')
    })
  
    loadDeviceData()
    applyTheme()
  
    if ('serviceWorker' in navigator) {
      if (!import.meta.env.PROD) {
        navigator.serviceWorker.getRegistrations().then((registrations) => {
          registrations.forEach((registration) => registration.unregister())
        })
        if ('caches' in window) {
          window.caches.keys().then((keys) => {
            keys.filter((key) => key.startsWith('budgetyar-')).forEach((key) => window.caches.delete(key))
          })
        }
      }
    }
  
    if (isAndroidNative.value) {
      refreshBankNotifications()
    }

    cloudLastSnapshotJson = buildCloudSnapshotJson()
    void checkCloudSession().then((authenticated) => {
      if (!authenticated || storageMode.value !== 'cloud' || cloudConflict.value) return
      if (cloudDirty.value && cloudSnapshotVersion.value > 0) {
        cloudReadyForAutoSync = true
        void syncCloudSnapshot(true)
      } else if (cloudSnapshotVersion.value > 0) {
        void fetchCloudSnapshot(false, true)
      } else {
        cloudSyncMessage.value = 'برای شروع، داده‌های این دستگاه را منتقل یا داده‌های ابری را دریافت کنید'
      }
    })
  
    nextTick(scheduleChartSync)
  })
  
  onBeforeUnmount(() => {
    document.removeEventListener('visibilitychange', refreshCalendarOnVisibilityChange)
    window.removeEventListener('budgetyar-account-changed', handleAccountChanged)
    window.removeEventListener('storage', handleDeviceStorageChanged)
    if (calendarRefreshTimer) clearTimeout(calendarRefreshTimer)
    calendarRefreshTimer = null
    unbindMobileViewport()
    destroyCharts()
    if (cloudAutoSyncTimer) clearTimeout(cloudAutoSyncTimer)
    cloudAutoSyncTimer = null
  })
  
  watch(
    [transactions, categories, tags, budgets, creditLimit, creditAdjustments, installments,
      subscriptions, goals, goalTransactions, recurringItems, debts, categorizationRules, incomeSettings, deletedDefaultRuleIds],
    () => { if (persistDeviceSnapshot()) scheduleCloudAutoSync() },
    { deep: true },
  )

  watch(themeMode, (value) => {
    saveDeviceValue(THEME_STORAGE_KEY, () => value)
    applyTheme(value)
    destroyCharts()
    nextTick(scheduleChartSync)
  })

  watch(marketRates, () => {
    if (deviceReadBlocked.value || deviceLoading) return
    activeGoals.value.forEach((goal) => {
      if (goal.trackingMode !== 'FIXED_MONEY') refreshGoalState(goal.id)
    })
  }, { deep: true })
  
  watch(
    [
      expenseShareChartData,
      categoryBarChartData,
      trendLineChartData,
      statsExpenseMixChartData,
      statsBudgetUsageChartData,
      statsDailyExpenseChartData,
      statsWeeklyFlowChartData,
      statsCashFlowChartData,
      statsEssentialChartData,
      statsPaymentMethodChartData,
      statsMonthlyTrendChartData,
      statsCommitmentChartData,
    ],
    () => {
      nextTick(scheduleChartSync)
    },
    { deep: true },
  )
  
  watch(activeSection, () => {
    destroyCharts()
    nextTick(scheduleChartSync)
  })
}


