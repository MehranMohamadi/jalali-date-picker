import { fileURLToPath } from 'node:url'

const releaseFeatures = {
  aiAdvice: process.env.BUDGETYAR_ENABLE_AI_ADVICE === '1',
  pro: process.env.BUDGETYAR_ENABLE_PRO === '1',
  marketRates: process.env.BUDGETYAR_ENABLE_MARKET_RATES === '1',
  mcp: process.env.BUDGETYAR_ENABLE_MCP === '1',
}

export default defineNuxtConfig({
  runtimeConfig: {
    public: {
      buildId: process.env.BUDGETYAR_BUILD_ID || 'development',
      releaseFeatures,
      marketRatesKey: releaseFeatures.marketRates ? (process.env.NUXT_PUBLIC_BRS_API_KEY || process.env.BRS_API_KEY || '') : '',
    },
  },
  nitro: {
    prerender: { routes: ['/pro'] },
    publicAssets: [{
      baseURL: '/ocr',
      dir: fileURLToPath(new URL('../node_modules/@tesseract.js-data/fas/4.0.0_best_int', import.meta.url)),
    }],
  },
  compatibilityDate: '2026-06-28',
  experimental: {
    appManifest: false,
  },
  modules: ['@nuxtjs/tailwindcss', '../src/module'],
  app: {
    head: {
      script: process.env.NODE_ENV === 'production' ? [{ src: '/update-bootstrap.js' }] : [],
      htmlAttrs: {
        lang: 'fa',
        dir: 'rtl',
      },
      title: 'جیب‌طلا | مدیریت هوشمند دخل‌وخرج',
      meta: [
        { name: 'theme-color', content: '#09090b' },
        { name: 'mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-title', content: 'جیب‌طلا' },
        { name: 'apple-mobile-web-app-status-bar-style', content: 'black-translucent' },
        { name: 'description', content: 'داشبورد فارسی مدیریت دخل‌وخرج، هدف‌های مالی و پس‌انداز با رویکرد آفلاین‌فرست' },
      ],
      link: [
        { rel: 'manifest', href: '/manifest.webmanifest' },
        { rel: 'icon', type: 'image/png', sizes: '192x192', href: '/icons/icon-192.png' },
        { rel: 'apple-touch-icon', href: '/icons/icon-192.png' },
      ],
    },
  },
  tailwindcss: {
    configPath: '../tailwind.config.ts',
    viewer: false,
  },
  devtools: { enabled: true },
})
