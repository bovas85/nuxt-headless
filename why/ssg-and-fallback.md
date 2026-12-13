# Why Netlify SSG, WordPress Mock Fallback, and Local Docker Parity

**Decision:** `nuxt-headless` targets Netlify static site generation (SSG) on
Node `22` (`netlify.toml`, `.nvmrc`), keeps the built-in mock-data fallback in
`app/composables/useWpApi.ts` when `NUXT_PUBLIC_WP_DOMAIN` is unreachable, and
preserves `wordpress/` Docker local dev kit parity (`docker-compose.yml`,
`themes/moustache`, and `plugins/moustache`).

**Why:** Static builds (`yarn generate`) and CI verification run in environments
without a live WordPress backend or persistent runtime secrets. Without the
mock-data fallback in `app/composables/useWpApi.ts`, unreachable WordPress REST
endpoints break static prerendering for `/` and `/privacy-policy`. Removing or
drifting `wordpress/` breaks local end-to-end CMS testing against the same ACF
fields, custom post types, and image sizes expected by the frontend.

**So:** Keep `netlify.toml` configured for `yarn generate` publishing `dist/`
with `NODE_VERSION = "22"`. Preserve the `catch` fallback object in
`fetchHomePage` inside `app/composables/useWpApi.ts`, and keep
`wordpress/docker-compose.yml`, the custom `moustache` theme, and the custom
`moustache` plugin aligned with the REST payload shapes consumed by Nuxt.
