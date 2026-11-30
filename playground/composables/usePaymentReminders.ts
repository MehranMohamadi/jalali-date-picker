import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { getNextUnpaidInstallmentIndex } from '../../src/utils/installmentLedger'

interface BudgetyarInboxPlugin {
  addListener(event: 'inboxChanged', listener: () => void): Promise<PluginListenerHandle>
  getInbox(): Promise<{ text: string; shareId: number; openReminders: boolean; hasImage?: boolean; quickExpense?: boolean }>
  readSharedImage(options: { shareId: number }): Promise<{ mime: string; data: string }>
  updateWidget(options: { enabled: boolean; visible: boolean; spent: string; remaining: string }): Promise<void>
  acknowledgeShare(options: { shareId: number }): Promise<void>
  reminderStatus(): Promise<{ enabled: boolean }>
  enableReminders(): Promise<{ enabled: boolean }>
  scheduleReminders(options: { times: number[] }): Promise<void>
}

const inbox = registerPlugin<BudgetyarInboxPlugin>('BudgetyarInbox')
const remindersSetting = 'budgetyar-payment-reminders-enabled'
const snoozeSetting = 'budgetyar-payment-reminders-snoozed'
const nativeAvailable = ref(false)
const widgetAvailable = ref(false)
const widgetEnabled = ref(false)
const widgetError = ref('')
const widgetSetting = 'budgetyar-widget-enabled'
const nativeEnabled = ref(false)
const nativeError = ref('')
const clock = ref(0)
const savedSnoozes = ref<Record<string, number>>({})

export function usePaymentReminders() {
  const budgetyar = useBudgetyar()
  const router = useRouter()
  const sharedImage = useSharedReceiptImage()
  const { amountsHidden, lockEnabled } = usePrivacy()
  const { currentUser } = useAuth()
  const scope = computed(() => currentUser.value?.id ?? 'device')

  const occurrences = computed(() => {
    if (budgetyar.deviceReadBlocked.value) return []
    const installments = budgetyar.installments.value.flatMap((plan) => {
      const index = getNextUnpaidInstallmentIndex(plan)
      if (index < 0) return []
      const date = budgetyar.getInstallmentDueDate(plan, index)
      return [{
        key: JSON.stringify([scope.value, 'installment', plan.id, index, date]),
        title: plan.title, date, label: '‏قسط', action: '‏ثبت پرداخت', amount: plan.amount,
        pay: () => budgetyar.payInstallment(plan, { date: budgetyar.todayKey.value }),
      }]
    })
    const recurring = budgetyar.activeRecurringItems.value.flatMap((item) => {
      if (!item.isSubscription || item.type !== 'expense') return []
      const date = budgetyar.getRecurringNextDueDate(item)
      if (!date) return []
      return [{
        key: JSON.stringify([scope.value, 'renewal', item.id, date]),
        title: item.title, date, label: '‏تمدید دوره‌ای', action: '‏ثبت پرداخت', amount: item.amount,
        pay: () => budgetyar.markRecurringItemPaid(item, date),
      }]
    })
    const subscriptions = budgetyar.subscriptions.value.map((item) => ({
      key: JSON.stringify([scope.value, 'subscription', item.id, item.endDate]),
      title: item.title, date: item.endDate, label: '‏پایان اشتراک', action: '‏ویرایش تاریخ تمدید', amount: undefined,
      pay: () => { void router.push({ path: '/subscriptions', query: { renew: item.id } }) },
    }))
    return [...installments, ...recurring, ...subscriptions].sort((a, b) => a.date.localeCompare(b.date))
  })

  function snoozeUntil(key: string) {
    return savedSnoozes.value[key] ?? 0
  }

  const due = computed(() => occurrences.value.filter((item) => item.date <= budgetyar.todayKey.value && snoozeUntil(item.key) <= clock.value))

  async function act(key: string) {
    const item = due.value.find((entry) => entry.key === key)
    if (!item) return
    if (item.amount === undefined) {
      item.pay()
      return
    }
    if (await budgetyar.askConfirm({
      title: '‏تأیید ثبت پرداخت',
      message: `‏پرداخت «${item.title}» به مبلغ ${budgetyar.formatMoney(item.amount)} ثبت شود؟`,
      confirmText: '‏ثبت پرداخت',
    })) due.value.find((entry) => entry.key === key && entry.amount === item.amount && entry.title === item.title)?.pay()
  }

  function snooze(key: string) {
    if (!due.value.some((item) => item.key === key)) return
    const next = Object.fromEntries(Object.entries(savedSnoozes.value).filter(([, end]) => end > Date.now()))
    next[key] = Date.now() + 60 * 60 * 1000
    try {
      localStorage.setItem(snoozeSetting, JSON.stringify(next))
      savedSnoozes.value = next
    } catch {
      nativeError.value = '‏زمان یادآوری ذخیره نشد.'
    }
  }

  const schedule = computed(() => {
    if (!nativeEnabled.value) return []
    const today = budgetyar.todayKey.value
    const times = occurrences.value.flatMap((item) => {
      const iso = budgetyar.jalaliInputToIso(item.date < today ? today : item.date)
      if (!iso) return []
      return [snoozeUntil(item.key) || new Date(`${iso}T09:00:00`).getTime()]
    })
    return [...new Set(times)].sort((a, b) => a - b).slice(0, 60)
  })

  async function syncSchedule() {
    if (!nativeAvailable.value) return
    try {
      await inbox.scheduleReminders({ times: schedule.value })
    } catch {
      nativeError.value = '‏زمان‌بندی اعلان‌های گوشی انجام نشد.'
    }
  }

  async function setNativeReminders(enabled: boolean) {
    nativeError.value = ''
    try {
      const allowed = !enabled || (await inbox.enableReminders()).enabled
      if (!allowed) {
        nativeError.value = '‏اجازهٔ اعلان را در تنظیمات گوشی فعال کنید.'
        return
      }
      localStorage.setItem(remindersSetting, enabled ? 'yes' : 'no')
      nativeEnabled.value = enabled
      await syncSchedule()
    } catch {
      nativeError.value = '‏تنظیم اعلان‌های گوشی ذخیره نشد.'
    }
  }

  async function syncWidget() {
    const visible = widgetEnabled.value && !amountsHidden.value && !lockEnabled.value && !budgetyar.deviceReadBlocked.value
    try {
      await inbox.updateWidget({
        enabled: widgetEnabled.value,
        visible,
        spent: visible ? budgetyar.formatMoney(budgetyar.todayExpense.value) : '',
        remaining: visible ? (budgetyar.totalBudget.value > 0
          ? budgetyar.formatMoney(budgetyar.totalBudget.value - budgetyar.totalExpense.value) : '‏بودجه تعیین نشده') : '',
      })
      widgetAvailable.value = true
      widgetError.value = ''
    } catch {
      if (widgetAvailable.value) widgetError.value = '‏به‌روزرسانی ویجت انجام نشد.'
    }
  }

  async function setWidgetEnabled(enabled: boolean) {
    try {
      localStorage.setItem(widgetSetting, enabled ? 'yes' : 'no')
      widgetEnabled.value = enabled
      await syncWidget()
    } catch { widgetError.value = '‏تنظیم ویجت ذخیره نشد.' }
  }

  function start() {
    let listener: PluginListenerHandle | undefined
    let timer: ReturnType<typeof setInterval> | undefined
    let disposed = false
    let reading = false
    let readAgain = false
    let acceptedShare = 0
    let quickExpense = false

    async function readInbox() {
      if (!nativeAvailable.value || disposed) return
      if (reading) { readAgain = true; return }
      reading = true
      try {
        const result = await inbox.getInbox()
        if (disposed) return
        if (result.openReminders) void router.push('/notifications')
        quickExpense ||= Boolean(result.quickExpense)
        const canOpenDraft = !budgetyar.isModalOpen.value && !budgetyar.deviceReadBlocked.value && !budgetyar.confirmDialog.isOpen.value
        if (quickExpense && canOpenDraft && !result.hasImage && !result.text) {
          quickExpense = false
          budgetyar.isMobileMenuOpen.value = false
          budgetyar.openModal('expense')
        }
        if (result.hasImage && canOpenDraft && result.shareId !== acceptedShare) {
          const shareId = result.shareId
          try {
            const file = await inbox.readSharedImage({ shareId })
            if (disposed) return
            const target = await router.push('/receipt-scan')
            if (target && router.currentRoute.value.path !== '/receipt-scan') return
            const decoded = atob(file.data)
            const bytes = new Uint8Array(decoded.length)
            for (let index = 0; index < decoded.length; index += 1) bytes[index] = decoded.charCodeAt(index)
            sharedImage.value = new Blob([bytes], { type: file.mime })
          } catch {
            budgetyar.pushToast('‏تصویر اشتراک‌گذاری‌شده قابل خواندن نیست. فرمت JPEG، PNG یا WebP تا ۵ مگابایت را انتخاب کنید.')
          }
          acceptedShare = shareId
          await inbox.acknowledgeShare({ shareId })
        }
        if (result.text && result.shareId !== acceptedShare && budgetyar.openSharedReceipt(result.text)) {
          acceptedShare = result.shareId
          await inbox.acknowledgeShare({ shareId: result.shareId })
        }
      } catch {
        // Older shells may not expose the inbox.
      } finally {
        reading = false
        if (readAgain) {
          readAgain = false
          void readInbox()
        }
      }
    }

    function refresh() {
      clock.value = Date.now()
      if (!document.hidden) void readInbox()
    }

    if (import.meta.client) {
      watch([budgetyar.isModalOpen, budgetyar.deviceReadBlocked, budgetyar.confirmDialog.isOpen], () => { void readInbox() })
      watch(() => JSON.stringify(schedule.value), () => { void syncSchedule() })
      watch([amountsHidden, lockEnabled, budgetyar.deviceReadBlocked, budgetyar.todayKey, budgetyar.todayExpense,
        budgetyar.totalBudget, budgetyar.totalExpense], () => { if (widgetAvailable.value) void syncWidget() })
    }
    onMounted(async () => {
      refresh()
      timer = setInterval(refresh, 30_000)
      document.addEventListener('visibilitychange', refresh)
      try {
        const value = JSON.parse(localStorage.getItem(snoozeSetting) ?? '{}') as Record<string, unknown> | null
        savedSnoozes.value = Object.fromEntries(Object.entries(value ?? {}).filter(
          (entry): entry is [string, number] => typeof entry[1] === 'number' && entry[1] > Date.now(),
        ))
      } catch { /* Keep reminders visible if the device preference cannot be read. */ }
      if (Capacitor.getPlatform() !== 'android' || !Capacitor.isPluginAvailable('BudgetyarInbox')) return
      try {
        const status = await inbox.reminderStatus()
        if (disposed) return
        nativeAvailable.value = true
        widgetEnabled.value = localStorage.getItem(widgetSetting) === 'yes'
        void syncWidget()
        nativeEnabled.value = status.enabled && localStorage.getItem(remindersSetting) === 'yes'
        listener = await inbox.addListener('inboxChanged', readInbox)
        if (disposed) { await listener.remove(); return }
        void readInbox()
        void syncSchedule()
      } catch { /* The in-app reminders remain available. */ }
    })
    onBeforeUnmount(() => {
      disposed = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
      void listener?.remove()
    })
  }

  return { due, act, snooze, nativeAvailable, nativeEnabled, nativeError, setNativeReminders, widgetAvailable, widgetEnabled, widgetError, setWidgetEnabled, start }
}
