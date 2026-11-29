<script setup lang="ts">
const budgetyar = useBudgetyar()
const { due, act, snooze, nativeAvailable, nativeEnabled, nativeError, setNativeReminders } = usePaymentReminders()
const {
  isAndroidNative,
  isNotificationsLoading,
  bankNotificationStatus,
  bankApps,
  bankSuggestions,
  selectedBankPackage,
  refreshBankNotifications,
  openNotificationAccessSettings,
  updateSelectedBankPackage,
  acceptBankSuggestion,
  getBankSuggestionMatches,
  dismissBankSuggestion,
  formatSuggestionDate,
  getCategory,
  formatMoney,
} = budgetyar
</script>

<template>
  <section class="workspace-page notifications-page" data-section="اعلان‌ها">
    <div class="section-title">
      <div>
        <h2>اعلان‌ها</h2>
        <p>‏یادآوری پرداخت و پیشنهاد ثبت هزینه از اعلان بانکی</p>
      </div>
      <button class="soft-button" type="button" :disabled="!isAndroidNative || isNotificationsLoading" @click="refreshBankNotifications(true)">
        تازه‌سازی
      </button>
    </div>

    <section class="notification-panel" aria-labelledby="payment-reminders-title">
      <h3 id="payment-reminders-title">‏یادآوری پرداخت</h3>
      <button v-if="nativeAvailable" class="soft-button" type="button" @click="setNativeReminders(!nativeEnabled)">
        {{ nativeEnabled ? '‏خاموش‌کردن اعلان گوشی' : '‏فعال‌کردن اعلان گوشی' }}
      </button>
      <p v-if="nativeError" role="status">{{ nativeError }}</p>
      <div v-if="due.length" class="notification-list">
        <article v-for="item in due" :key="item.key" class="notification-suggestion">
          <div>
            <small>{{ item.label }} · <bdi dir="ltr">{{ item.date }}</bdi></small>
            <strong>{{ item.title }}</strong>
            <span v-if="item.amount !== undefined">{{ formatMoney(item.amount) }}</span>
          </div>
          <div class="notification-actions">
            <button class="primary-button" type="button" @click="act(item.key)">{{ item.action }}</button>
            <button class="soft-button" type="button" @click="snooze(item.key)">‏یک ساعت بعد یادآوری کن</button>
          </div>
        </article>
      </div>
      <p v-else>‏یادآوری فعالی ندارید.</p>
    </section>

    <EmptyState
      v-if="!isAndroidNative"
      title="خواندن اعلان‌ها فقط در نسخه Android Native فعال است."
      text="نسخه PWA و مرورگر به اعلان‌های اپ‌های دیگر گوشی دسترسی ندارند."
    />

    <div v-else class="notification-panel">
      <div class="notification-status-grid" :class="{ 'notification-status-grid--single': bankNotificationStatus.isEnabled }">
        <article v-if="!bankNotificationStatus.isEnabled" class="notification-status">
          <small>دسترسی اعلان</small>
          <strong>غیرفعال</strong>
          <button class="soft-button" type="button" @click="openNotificationAccessSettings">
            تنظیم دسترسی
          </button>
        </article>
        <label class="notification-status">
          <small>اپ منبع</small>
          <BudgetyarSelect :value="selectedBankPackage" @change="updateSelectedBankPackage">
            <option value="">انتخاب اپ منبع</option>
            <option v-for="app in bankApps" :key="app.packageName" :value="app.packageName">
              {{ app.label }}
            </option>
          </BudgetyarSelect>
        </label>
      </div>

      <div v-if="bankSuggestions.length" class="notification-list">
        <article v-for="suggestion in bankSuggestions" :key="suggestion.id" class="notification-suggestion">
          <div>
            <small>{{ suggestion.sourceApp }} · {{ formatSuggestionDate(suggestion.postTime) }}</small>
            <strong>{{ suggestion.title }}</strong>
            <span>{{ getCategory(suggestion.category).icon }} {{ getCategory(suggestion.category).label }} · {{ formatMoney(suggestion.amount) }}</span>
          </div>
          <div class="notification-actions">
            <button
              v-for="match in getBankSuggestionMatches(suggestion)"
              :key="`${match.kind}:${match.id}`"
              class="soft-button"
              type="button"
              @click="acceptBankSuggestion(suggestion, match)"
            >
              {{ match.kind === 'installment' ? '‏اتصال به قسط' : '‏ادغام با تراکنش' }} «{{ match.title }}» · <bdi dir="ltr">{{ match.date }}</bdi>
            </button>
            <button class="primary-button" type="button" @click="acceptBankSuggestion(suggestion)">‏ثبت هزینه</button>
            <button class="soft-button" type="button" @click="dismissBankSuggestion(suggestion.id)">رد</button>
          </div>
        </article>
      </div>

      <EmptyState
        v-else
        compact
        title="پیشنهاد تازه‌ای ندارید."
        :text="bankNotificationStatus.isEnabled ? 'اعلان‌های هزینهٔ اپ انتخاب‌شده اینجا نمایش داده می‌شوند.' : 'بعد از فعال‌سازی دسترسی و انتخاب اپ، اعلان‌های هزینه اینجا می‌آیند.'"
      />
    </div>
  </section>
</template>
