import type { ProxyOptions } from 'vite'

const target = process.env.FPV_API || 'http://localhost:8080'

// Built, the app is embedded in Webb.dll and served at /arena. In dev it runs at the root.
const built = process.env.NODE_ENV === 'production'

// FPVTrackside trusts its own machine only when Origin matches Host. The proxy changes
// Host, so this page's own Origin has to follow. Any other website's Origin is left alone.
const proxy: ProxyOptions = {
  target,
  changeOrigin: true,
  configure: (server) => {
    server.on('proxyReq', (outgoing, incoming) => {
      if (incoming.headers.origin === `http://${incoming.headers.host}`) outgoing.setHeader('origin', target)
    })
  },
}

export default defineNuxtConfig({
  compatibilityDate: '2026-09-01',
  modules: ['@nuxt/ui'],
  ssr: false,
  devtools: { enabled: false },
  telemetry: false,
  css: ['~/assets/css/main.css'],
  app: {
    baseURL: built ? '/arena/' : '/',
    head: {
      title: 'FPVTrackside Arena',
      htmlAttrs: { lang: 'en' },
      meta: [{ name: 'viewport', content: 'width=device-width, initial-scale=1' }],
    },
  },
  colorMode: { preference: 'dark', fallback: 'dark' },
  fonts: {
    families: [{ name: 'Barlow Condensed', provider: 'google', weights: [400, 500, 600, 700], styles: ['normal'], subsets: ['latin', 'latin-ext'] }],
  },
  icon: { provider: 'none', clientBundle: { scan: true } },
  typescript: { strict: true },
  nitro: { output: { publicDir: '../Webb/Arena/UI' } },
  vite: { server: { proxy: { '/api': proxy, '/events': proxy, '/seeder': proxy, '/pilot-photos': proxy } } },
})
