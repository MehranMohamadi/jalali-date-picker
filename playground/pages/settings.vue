<script setup lang="ts">
import { registerPlugin } from '@capacitor/core'
import { Cloud, CloudDownload, CloudUpload, Download, HardDrive, Palette, PlugZap, RefreshCw, Smartphone, Upload } from 'lucide-vue-next'
import { APP_VERSION } from '../version'

const latestApkUrl = '/downloads/budgetyar-latest.apk'
const nativeUpdates = registerPlugin<{ openApkDownload(): Promise<void> }>('BudgetyarUpdates')
const budgetyar = useBudgetyar()
const { widgetAvailable, widgetEnabled, widgetError, setWidgetEnabled } = usePaymentReminders()
const { amountsHidden, lockEnabled, lockAvailable, nativeSupported, busy: privacyBusy, message: privacyMessage, toggleLock, refreshLock } = usePrivacy()
onMounted(() => { void refreshLock() })
const { pro, mcp } = useRuntimeConfig().public.releaseFeatures
const auth = useAuth()
const { billing, refreshBilling } = useBilling()
onMounted(async () => { await auth.initAuth(); if (pro) await refreshBilling() })
const subscriptionStatusText = computed(() => {
  const labels: Record<string, string> = { pending: '‏در انتظار تأیید', active: '‏فعال', expired: '‏پایان‌یافته', cancelled: '‏لغوشده' }
  return labels[billing.value?.subscription?.status ?? ''] || ''
})
const subscriptionExpiryText = computed(() => billing.value?.subscription?.expiresAt ? new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium' }).format(new Date(billing.value.subscription.expiresAt)) : '')
const updates = useAppUpdates()
const updateState = updates.state
const isDevelopment = import.meta.dev
const backupInput = ref<HTMLInputElement | null>(null)
const {
  themeMode,
  isStandalone,
  isAndroidNative,
  cloudAuthStatus,
  cloudAuthMessage,
  cloudSnapshotVersion,
  cloudSyncStatus,
  cloudSyncMessage,
  storageMode,
  cloudDirty,
  cloudConflict,
  canLoadDevelopmentData,
  setThemeMode,
  exportReport,
  importBackup,
  backupImportBusy,
  exportPreviousBackup,
  deleteDeviceAccountData,
  loadDevelopmentData,
  installApp,
  setStorageMode,
  testCloudConnection,
  migrateLocalDataToCloud,
  downloadCloudSnapshot,
  pushToast,
} = budgetyar

function chooseBackupFile() {
  backupInput.value?.click()
}

async function downloadLatestApk(event: MouseEvent) {
  if (!isAndroidNative.value) return
  event.preventDefault()
  try {
    await nativeUpdates.openApkDownload()
  } catch {
    try {
      await navigator.clipboard.writeText(new URL(latestApkUrl, location.origin).href)
      pushToast('‏لینک دانلود کپی شد؛ آن را در مرورگر گوشی باز کنید.')
    } catch {
      location.assign(latestApkUrl)
    }
  }
}
</script>

<template>
  <div class="settings-page">
    <div class="settings-layout">
      <section class="settings-panel glass-panel">
        <div class="settings-panel-head">
          <span class="settings-panel-icon"><Smartphone :size="20" aria-hidden="true" /></span>
          <div><h2>‏حریم خصوصی</h2><p>‏نمایش مبلغ‌ها و قفل این دستگاه را تنظیم کن.</p></div>
        </div>
        <div class="settings-actions">
          <PrivacyToggle />
          <button v-if="nativeSupported" class="soft-button settings-action" type="button" :disabled="privacyBusy || (!lockAvailable && !lockEnabled)" :aria-pressed="lockEnabled" @click="toggleLock">
            {{ privacyBusy ? '‏در انتظار تأیید…' : lockEnabled ? '‏غیرفعال‌کردن قفل برنامه' : '‏فعال‌کردن قفل برنامه' }}
          </button>
        </div>
        <p v-if="amountsHidden" class="settings-hint">‏مبلغ‌ها و نمودارها پنهان‌اند؛ برای ویرایش مبلغ، ابتدا نمایش آن‌ها را فعال کن.</p>
        <p v-if="nativeSupported" class="settings-hint">‏قفل در شروع و پس از بازگشت به برنامه با اثر انگشت یا رمز گوشی باز می‌شود. هنگام فعال‌بودن قفل، گرفتن تصویر از صفحه نیز محدود می‌شود.</p>
        <p v-else class="settings-hint">‏قفل اثر انگشت در نسخهٔ جدید اپ اندروید در دسترس است.</p>
        <p v-if="nativeSupported && !lockAvailable" class="settings-hint">‏اثر انگشت یا رمز صفحهٔ قفل گوشی را فعال کن، سپس <button type="button" class="soft-button" @click="refreshLock">‏دوباره بررسی کن</button>.</p>
        <template v-if="widgetAvailable">
          <button type="button" class="soft-button settings-action" :aria-pressed="widgetEnabled" @click="setWidgetEnabled(!widgetEnabled)">
            {{ widgetEnabled ? '‏پنهان‌کردن مبلغ‌ها در ویجت' : '‏نمایش مبلغ‌ها در ویجت اندروید' }}
          </button>
          <p class="settings-hint">‏مبلغ‌ها در صفحهٔ اصلی گوشی دیده می‌شوند. با پوشاندن مبلغ‌ها یا فعال‌بودن قفل برنامه، ویجت مبلغ نشان نمی‌دهد.</p>
          <p v-if="widgetError" role="status">{{ widgetError }}</p>
        </template>
        <p class="settings-hint">‏پنهان‌کردن مبلغ‌ها فقط نمایش را تغییر می‌دهد؛ فایل پشتیبان و خروجی گزارش شامل مبلغ‌های اصلی هستند.</p>
        <p v-if="privacyMessage" class="settings-message" role="status">{{ privacyMessage }}</p>
      </section>
      <section v-if="pro" class="settings-panel glass-panel">
        <div class="settings-panel-head">
          <span class="settings-panel-icon"><Cloud :size="20" aria-hidden="true" /></span>
          <div><h2>‏حساب و اشتراک</h2><p>‏طرح فعلی: {{ billing ? (billing.plan === 'pro' ? 'Pro' : '‏رایگان') : '‏در حال بررسی' }}</p></div>
        </div>
        <p v-if="billing?.subscription" class="settings-hint">‏وضعیت اشتراک: {{ subscriptionStatusText }}<span v-if="subscriptionExpiryText"> · ‏اعتبار تا {{ subscriptionExpiryText }}</span></p>
        <div class="settings-actions"><NuxtLink to="/pro" class="soft-button settings-action">‏مشاهده یا مدیریت Pro</NuxtLink></div>
      </section>

      <section class="settings-panel glass-panel">
        <div class="settings-panel-head">
          <span class="settings-panel-icon"><Palette :size="20" aria-hidden="true" /></span>
          <div><h2>‏ظاهر برنامه</h2><p>‏رنگی را انتخاب کن که خواندنش برایت راحت‌تر است.</p></div>
        </div>
        <div class="theme-options" role="group" aria-label="‏پوستهٔ برنامه">
          <button type="button" class="theme-option" :class="{ active: themeMode === 'dark' }" :aria-pressed="themeMode === 'dark'" @click="setThemeMode('dark')">
            <span class="theme-swatch dark" aria-hidden="true" />‏تاریک
          </button>
          <button type="button" class="theme-option" :class="{ active: themeMode === 'light' }" :aria-pressed="themeMode === 'light'" @click="setThemeMode('light')">
            <span class="theme-swatch light" aria-hidden="true" />‏روشن
          </button>
          <button type="button" class="theme-option" :class="{ active: themeMode === 'forest' }" :aria-pressed="themeMode === 'forest'" @click="setThemeMode('forest')">
            <span class="theme-swatch forest" aria-hidden="true" />‏بنفش
          </button>
        </div>
      </section>

      <section id="device-backup" class="settings-panel glass-panel">
        <div class="settings-panel-head">
          <span class="settings-panel-icon"><HardDrive :size="20" aria-hidden="true" /></span>
          <div><h2>‏پشتیبان‌گیری</h2><p>‏یک نسخه از اطلاعاتت را در فایل نگه دار یا فایل قبلی را بازیابی کن.</p></div>
        </div>
        <div class="settings-actions">
          <button class="primary-button settings-action" type="button" @click="exportReport('JSON')">
            <Download :size="18" aria-hidden="true" />‏ذخیرهٔ فایل پشتیبان
          </button>
          <button class="soft-button settings-action" type="button" :disabled="backupImportBusy" @click="chooseBackupFile">
            <Upload :size="18" aria-hidden="true" />‏بازیابی از فایل
          </button>
          <NuxtLink to="/change-history" class="soft-button settings-action">‏تاریخچهٔ تغییرات</NuxtLink>
          <button class="soft-button settings-action" type="button" :disabled="backupImportBusy" @click="exportPreviousBackup">
            <Download :size="18" aria-hidden="true" />‏فایل قبل از آخرین بازیابی
          </button>
          <input ref="backupInput" class="settings-file-input" type="file" accept="application/json,.json" aria-label="‏انتخاب فایل پشتیبان" @change="importBackup" />
        </div>
        <p class="settings-hint">‏نسخهٔ قبل از آخرین بازیابی برای همین حساب روی دستگاه می‌ماند؛ پاک‌کردن دادهٔ مرورگر آن را هم حذف می‌کند. فایل پشتیبان را جداگانه در جای امن نگه دار.</p>
        <p class="settings-hint">‏فایل پشتیبان و نسخه‌های روی دستگاه رمزگذاری نشده‌اند. فایل را در فضای امن نگه دار و روی دستگاه مشترک از حساب جداگانهٔ سیستم‌عامل استفاده کن؛ خروج از حساب، دادهٔ ذخیره‌شدهٔ دستگاه را پاک نمی‌کند.</p>
        <button class="soft-button settings-action" type="button" :disabled="backupImportBusy" @click="deleteDeviceAccountData">‏حذف اطلاعات حساب فعلی از این دستگاه</button>
      </section>

      <section class="settings-panel settings-panel-wide glass-panel">
        <div class="settings-panel-head">
          <span class="settings-panel-icon"><Cloud :size="20" aria-hidden="true" /></span>
          <div><h2>‏محل نگهداری اطلاعات</h2><p>‏اطلاعات روی دستگاه می‌ماند؛ در صورت تمایل می‌توانی نسخهٔ ابری هم داشته باشی.</p></div>
        </div>
        <div class="storage-options" role="group" aria-label="‏محل نگهداری اطلاعات">
          <button type="button" class="storage-option" :class="{ active: storageMode === 'local' }" :aria-pressed="storageMode === 'local'" @click="setStorageMode('local')">
            <HardDrive :size="20" aria-hidden="true" />
            <span><strong>‏فقط این دستگاه</strong><small>‏بدون نیاز به حساب کاربری</small></span>
          </button>
          <button type="button" class="storage-option" :class="{ active: storageMode === 'cloud' }" :aria-pressed="storageMode === 'cloud'" @click="setStorageMode('cloud')">
            <Cloud :size="20" aria-hidden="true" />
            <span><strong>‏فضای ابری</strong><small>‏با حساب کاربری و انتقال دلخواه</small></span>
          </button>
        </div>
        <p v-if="storageMode === 'local'" class="settings-hint">‏اطلاعات فعلی روی این دستگاه است. برای نگهداری یک نسخهٔ دیگر، فایل پشتیبان بگیر.</p>
        <div v-else class="cloud-controls">
          <p v-if="cloudAuthStatus === 'checking' || cloudAuthStatus === 'unknown'" class="settings-hint" role="status">‏در حال بررسی حساب…</p>
          <NuxtLink v-else-if="cloudAuthStatus === 'unauthenticated'" to="/login" class="primary-button settings-action">‏ورود یا ساخت حساب</NuxtLink>
          <button v-else-if="cloudAuthStatus === 'unavailable'" class="soft-button settings-action" type="button" @click="budgetyar.checkCloudSession">‏تلاش دوباره برای اتصال</button>
          <template v-else-if="cloudAuthStatus === 'authenticated'">
            <div v-if="cloudConflict" class="settings-message" role="alert">
              <strong>‏تعارض نسخهٔ ابری</strong>
              <p>‏نسخهٔ روی این دستگاه و نسخهٔ ابری حفظ شده‌اند. ابتدا فایل نسخهٔ دستگاه را بگیرید. اگر نسخهٔ ابری را دریافت کنید، نسخهٔ فعلی به‌عنوان پشتیبان روی دستگاه نگه داشته می‌شود.</p>
              <button class="soft-button settings-action" type="button" @click="exportReport('JSON')">‏پشتیبان نسخهٔ این دستگاه</button>
            </div>
            <p class="settings-hint" role="status">
              {{ cloudDirty ? '‏تغییرات این دستگاه هنوز همگام‌سازی نشده‌اند.' : cloudSnapshotVersion ? '‏یک نسخه از اطلاعات در فضای ابری وجود دارد.' : '‏برای شروع، اطلاعات این دستگاه را ارسال کن یا نسخهٔ ابری را دریافت کن.' }}
            </p>
            <div class="settings-actions">
              <button class="primary-button settings-action" type="button" :disabled="cloudSyncStatus === 'working' || cloudConflict" @click="migrateLocalDataToCloud">
                <CloudUpload :size="18" aria-hidden="true" />‏ارسال اطلاعات این دستگاه
              </button>
              <button class="soft-button settings-action" type="button" :disabled="cloudSyncStatus === 'working'" @click="downloadCloudSnapshot">
                <CloudDownload :size="18" aria-hidden="true" />‏دریافت اطلاعات ابری
              </button>
            </div>
            <details class="settings-details">
              <summary>‏عیب‌یابی اتصال</summary>
              <button class="soft-button settings-action" type="button" :disabled="cloudSyncStatus === 'working'" @click="testCloudConnection">
                <PlugZap :size="18" aria-hidden="true" />‏آزمایش اتصال
              </button>
            </details>
          </template>
          <p v-if="cloudAuthStatus === 'unavailable' && cloudAuthMessage" class="settings-message" role="alert">{{ cloudAuthMessage }}</p>
          <p v-if="cloudSyncMessage && cloudSyncStatus !== 'idle'" class="settings-message" role="status">{{ cloudSyncMessage }}</p>
        </div>
      </section>

      <section class="settings-panel settings-panel-wide glass-panel">
        <div class="settings-panel-head">
          <span class="settings-panel-icon"><Smartphone :size="20" aria-hidden="true" /></span>
          <div><h2>‏برنامه</h2><p>‏نسخهٔ فعلی: {{ APP_VERSION }}</p></div>
        </div>
        <div class="settings-actions">
          <a :href="latestApkUrl" class="primary-button settings-action" download="budgetyar-latest.apk" @click="downloadLatestApk">
            <Download :size="18" aria-hidden="true" />‏دانلود آخرین APK اندروید
          </a>
          <button class="soft-button settings-action" type="button" :disabled="updateState.busy" @click="updates.check">
            <RefreshCw :size="18" aria-hidden="true" />{{ updateState.busy ? '‏در حال بررسی…' : '‏بررسی نسخهٔ جدید' }}
          </button>
          <button v-if="updateState.ready" class="primary-button settings-action" type="button" :disabled="updateState.busy" @click="updates.apply">‏اعمال به‌روزرسانی</button>
          <button v-if="!isStandalone && !isAndroidNative" class="soft-button settings-action" type="button" @click="installApp">‏نصب روی دستگاه</button>
        </div>
        <p v-if="updateState.message" class="settings-message" role="status">{{ updateState.message }}</p>
        <details v-if="isDevelopment && canLoadDevelopmentData" class="settings-details">
          <summary>‏ابزار توسعه</summary>
          <button class="soft-button settings-action" type="button" @click="loadDevelopmentData">‏بارگذاری دادهٔ نمونه</button>
        </details>
      </section>
      <section class="settings-panel settings-panel-wide glass-panel">
        <h2 class="settings-info-title">‏دربارهٔ جیب‌طلا</h2>
        <nav class="settings-actions" aria-label="‏راهنما و اطلاعات نسخهٔ آزمایشی">
          <NuxtLink to="/support" class="soft-button settings-action">‏راهنما و پشتیبانی</NuxtLink>
          <NuxtLink to="/privacy" class="soft-button settings-action">‏حریم خصوصی</NuxtLink>
          <NuxtLink to="/terms" class="soft-button settings-action">‏شرایط نسخهٔ آزمایشی</NuxtLink>
        </nav>
      </section>
      <details v-if="mcp" class="workspace-disclosure settings-connections">
        <summary class="soft-button">‏اتصال به ابزارها و Codex</summary>
        <McpConnections />
      </details>
    </div>
  </div>
</template>

<style scoped>
#device-backup { scroll-margin-top: 5rem; }
.settings-info-title { margin: 0; font-size: 1rem; }
.settings-page { display: grid; gap: 16px; }
.settings-heading { padding: 2px 4px; }
.settings-heading h1 { font-size: 1.5rem; margin: 0 0 4px; }
.settings-heading p { color: var(--muted); }
.settings-layout { display: grid; gap: 14px; grid-template-columns: repeat(2, minmax(0, 1fr)); }
.settings-panel { align-content: start; display: grid; gap: 16px; min-width: 0; padding: 18px; }
.settings-panel-wide { grid-column: 1 / -1; }
.settings-panel-head { align-items: start; display: flex; gap: 12px; }
.settings-panel-head > div { min-width: 0; }
.settings-panel-head h2 { font-size: 1rem; margin: 0 0 3px; }
.settings-panel-head p { color: var(--muted); font-size: .82rem; line-height: 1.7; }
.settings-panel-icon { align-items: center; background: color-mix(in srgb, var(--primary) 15%, transparent); border-radius: 11px; color: var(--primary); display: inline-flex; flex: 0 0 38px; height: 38px; justify-content: center; }
.theme-options { display: grid; gap: 8px; grid-template-columns: repeat(3, minmax(0, 1fr)); }
.theme-option { align-items: center; background: var(--panel-soft); border: 1px solid var(--line); border-radius: 11px; color: var(--text); display: flex; gap: 8px; justify-content: center; min-height: 52px; padding: 8px; }
.theme-option.active, .storage-option.active { background: color-mix(in srgb, var(--primary) 13%, var(--panel-strong)); border-color: var(--primary); }
.theme-swatch { border: 2px solid rgba(148, 163, 184, .45); border-radius: 50%; flex: 0 0 17px; height: 17px; width: 17px; }
.theme-swatch.dark { background: #111827; }
.theme-swatch.light { background: #f8fafc; }
.theme-swatch.forest { background: #382445; }
.settings-actions { display: flex; flex-wrap: wrap; gap: 9px; }
.settings-action { align-items: center; display: inline-flex; gap: 7px; justify-content: center; min-height: 42px; text-align: center; text-decoration: none; }
.settings-file-input { display: none; }
.storage-options { display: grid; gap: 10px; grid-template-columns: repeat(2, minmax(0, 1fr)); }
.storage-option { align-items: center; background: var(--panel-soft); border: 1px solid var(--line); border-radius: 12px; color: var(--text); display: flex; gap: 12px; min-height: 68px; padding: 12px; text-align: right; }
.storage-option > svg { color: var(--primary); flex: 0 0 auto; }
.storage-option span { display: grid; gap: 2px; }
.storage-option small { color: var(--muted); font-size: .74rem; }
.settings-hint, .settings-message { color: var(--muted); font-size: .82rem; line-height: 1.7; margin: 0; }
.cloud-controls { display: grid; gap: 12px; }
.settings-details { border-top: 1px solid var(--line); padding-top: 11px; }
.settings-details summary { color: var(--muted); cursor: pointer; font-size: .8rem; }
.settings-details .settings-action { margin-top: 10px; }
@media (max-width: 760px) {
  .settings-layout, .storage-options { grid-template-columns: 1fr; }
  .settings-panel { padding: 15px; }
  .settings-actions { display: grid; grid-template-columns: 1fr; }
  .theme-option { flex-direction: column; gap: 4px; font-size: .8rem; }
}
</style>
