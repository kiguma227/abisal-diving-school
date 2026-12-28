# Abisal — diving school landing page

A single-page, bilingual (Spanish / English) landing page for **Abisal**, a small diving school in Alicante. The page is built as one continuous descent: the background moves from the bright surface to deep water as you scroll, and a depth indicator shows the current depth in metres.

> **All business information on this site is fictional demonstration data.** The school, the instructors, prices, courses, opening hours, address (Muelle de Levante 12, 03001 Alicante), phone (+34 600 000 000), email (hola@abisal.example) and Instagram handle (@abisal.dive) are placeholders. The booking form is real, though: it stores each request and sends it to the site owner's private Telegram chat (see [Booking backend](#booking-backend)). The instructor names are attached to stock portraits of unrelated people.

## Running it

Open `index.html` directly in a browser (`file://` works), or serve the folder:

```bash
python -m http.server 8765
```

Then visit `http://127.0.0.1:8765/`. Add `?lang=en` or `?lang=es` to force a language.

There is no build step, no package manager, and no external request on page load: no CDN, no Google Fonts, no analytics, no cookies, no embedded map. The only external requests go to the booking Worker: loading the open dive sessions when the visitor gets near the form, and submitting the form.

The form can only submit from the published site. Opened from `file://` or a local server, the page works but the backend refuses the request, because it only accepts the origins listed in `worker/wrangler.jsonc`.

## Structure

```text
index.html
cancel.html        page behind the private cancel link
css/
  tokens.css       design tokens: colours, depth-zone stops, type scale, spacing, radii, easing, durations, glass parameters
  base.css         @font-face, reset, typography, layout primitives, focus styles, reveal and language crossfade
  components.css   shared button component (all variants), header capsule, nav and language "drops", depth rail and capsule, cards, form controls, accordion, lightbox, accessibility-mode overrides
  sections.css     the depth gradient system and every section layout
js/
  i18n/es.js       Spanish dictionary (registers on window.ABISAL_I18N)
  i18n/en.js       English dictionary (identical key structure)
  i18n.js          language detection, text and attribute application, Intl formatting, crossfade and scroll anchoring
  depth.js         the single passive scroll handler + requestAnimationFrame loop, depth interpolation, header hide/show, IntersectionObserver ink switching
  glass.js         cursor-following highlight, ripple, nav and language drops, mobile menu, Chromium refraction
  motion.js        hero word reveal, section reveals, instructor clip reveal, location counters, dive rope, hero parallax and rays, bubbles / marine snow canvas
  gallery.js       FLIP lightbox with keyboard, swipe and focus trap
  accordion.js     FAQ accordion
  form.js          booking form validation, submission, failure and confirmation states
  privacy.js       privacy policy dialog
  cancel.js        cancel page: shows the booking and cancels it after confirmation
  main.js          start-up order and failure handling
assets/
  images/          optimised WebP photos, og-image.jpg (1200×630), favicon.svg
  fonts/           Sora and Manrope, Latin subset, static .woff2 instances
worker/
  src/index.js     Cloudflare Worker: validation, storage, Telegram delivery and buttons, retries, clean-up
  migrations/      D1 database changes, applied in order
  wrangler.jsonc   Worker configuration (contains no secrets)
README.md
```

## Booking backend

The form posts JSON to a Cloudflare Worker, which runs entirely on Cloudflare's free plan together with a D1 database and one cron trigger.

1. The Worker repeats all validation on the server, using Alicante time for dates. It also refuses other origins, bodies over 8 KB, and submissions that fill the hidden trap field.
2. It saves the request in D1. The page shows its success message only after this step.
3. It sends the request to Telegram. If that fails, the cron trigger (every minute) retries after 1, 2, 4, 8 and 16 minutes, then every 30 minutes.

### Lead statuses

Every lead starts as `новая`. The Telegram message has three buttons: `Взял`, `Перезвонить` and `Отказ`. `Взял` and `Перезвонить` set the status in D1 and in the message itself. `Отказ` first asks for confirmation. `Да, удалить` deletes the lead from D1, along with its message and reminder in the chat, and cannot be undone. `Назад` brings the three buttons back and changes nothing.

* Telegram sends presses to `/telegram` on the Worker. The Worker checks Telegram's secret token header and accepts presses only from the connected chat. It registers this webhook itself, on the first scheduled run after the address, bot token or secret changes.
* Each Telegram update ID is stored for two days, so a press that Telegram delivers twice is applied once. Pressing the same button again changes nothing.
* For the weekly report, a refusal leaves only the date the lead was received, in the `refusals` table, for 90 days.
* Telegram lets bots delete only messages from the last 48 hours. An older message is replaced with "Заявка удалена." instead, which removes the personal data.
* The status is saved before the message is edited. If the edit fails, the cron trigger retries it every 5 minutes.
* Messages sent before this feature existed have no buttons.
* Errors are stored in the `errors` table for 90 days, without personal data.

### Dive sessions

Sessions are managed from the connected chat only:

* `/add 15.01.2027 09:30 8` adds a session: date, Madrid time and number of places (1 to 50). Mondays, past times, dates more than a year ahead and a second session at the same time are refused.
* `/sessions` lists the next 30 sessions, each with a cancel button that asks for confirmation.

The website loads the open sessions from `/sessions` on the Worker when the visitor gets near the form, and shows the free places. If there are none, or the list cannot load, the form asks for a preferred date as before. Visitors can always choose "Another date".

* **Free places:** the total minus the people in bookings that still exist, so `Отказ` frees the places by deleting the booking. The check is part of the SQL statement that saves the booking, so two people cannot take the same last place.
* **Closing time:** online booking for a session closes at 18:00 Madrid time the day before.
* **Cancelling a session:** the bot shows how many people are booked, then sends their details, with a button for each that opens WhatsApp with a cancellation message. The website does not notify them.
* **List of people:** when online booking closes, the bot sends the list for that session, with a button for each person that opens WhatsApp with a reminder. A session added after its closing time gets no list. If Telegram fails, the rest of the list is retried every 5 minutes until the session starts.
* **WhatsApp buttons:** they open `wa.me` in the language the visitor used on the website, and nothing is sent until the owner presses send. Nine-digit numbers starting with 6 to 9 are treated as Spanish. Shorter or unclear numbers without a country code get no button.

Sessions are stored in the `sessions` table and deleted 90 days after they take place.

### Private cancel link

After booking a session, the visitor sees a private link to `cancel.html`. Opening it only shows the session; the booking is cancelled when they press the button, any time before the session starts.

* The link holds the booking ID and a code derived from it with `HASH_KEY`, so nothing extra is stored and links cannot be guessed. Replacing `HASH_KEY` breaks the links already given out. The code sits after `#`, so browsers do not send it when loading the page.
* The status becomes `отменена клиентом`, the places are free at once, the buttons disappear from the Telegram message, and the bot sends a separate notice. Failed notices are retried every 5 minutes. Notices are never sent twice unless Telegram's reply is lost.
* The booking stays in D1 until its normal deletion date and has its own line in the weekly report.
* Someone who sends the same details again within 24 hours is told that the session is already booked, but does not get the link.

### Reminders

If a lead is still `новая` after 2 hours, the bot replies to its message with one reminder. Reminders go out only from 9:00 to 20:00 Madrid time, so a lead that comes due at night is reminded at 9:00. Each lead gets at most one. If Telegram clearly rejects a reminder, it is retried after 5 minutes; if the outcome is unknown, it is logged and not repeated.

### Weekly report

Every Monday from 9:00 Madrid time, the bot sends one report on leads received in the previous week, Monday to Sunday: the total and the number in each status at that moment. If Telegram rejects it, the Worker tries again every 5 minutes until midnight. The `last_report` row in `settings` prevents a second report on the same day.

### Limits and storage

* **Duplicates:** the browser reuses one request ID when a visitor tries again, and identical details within 24 hours are stored once. If Telegram accepts a message but its reply is lost, that message can arrive twice.
* **Rate limit:** 5 saved requests per hour from one IP address. Only a keyed hash of the address is stored, and it is removed within 24 hours.
* **Retention:** requests are deleted from D1 within 90 days, delivered or not. For session bookings, the 90 days start on the day of the dive.

To check that the backend is healthy, look in D1: `last_run` in the `settings` table shows the last scheduled run, `last_error` in `bookings` shows why a delivery is waiting, and the `errors` table lists everything that went wrong.

Secrets are stored in Cloudflare and never in this repository:

| Secret | Purpose |
| --- | --- |
| `TELEGRAM_BOT_TOKEN` | Token from @BotFather |
| `TELEGRAM_WEBHOOK_SECRET` | Random value that Telegram sends with every update, so the Worker can recognise it |
| `LINK_CODE` | Random code that connects a private chat: open `https://t.me/<bot>?start=<code>` |
| `HASH_KEY` | Random key for hashing IP addresses and request fingerprints |

To deploy a change, run `npx wrangler d1 migrations apply abisal-bookings --remote` and then `npx wrangler deploy` inside `worker/`. The Worker's address stays the same. To send requests to a different chat, delete the `chat_id` row from the `settings` table, then open the link above from the new account. To replace a leaked token, revoke it in @BotFather and run `npx wrangler secret put TELEGRAM_BOT_TOKEN`.

## How the depth system works

* Every section has its own `linear-gradient` from `--from` to `--to`. The `--to` of each section is the same token as the `--from` of the next, so there are no seams. The gradients are pure CSS and do not depend on document height.
* The five brief colours (`#EAF6F6`, `#9FD3D6`, `#1F6F8B`, `#0B2A3C`, `#07202E`) are the anchors. The in-between stops were interpolated in OKLab and fixed as hex tokens in `tokens.css`.
* A text-free **thermocline** band (minimum 208px) between Courses and First Dive carries the gradient from `#9FD3D6` to `#1F6F8B`. Dark text is used above it and light text below it. The mid tones in between give enough contrast to neither, which is why no text sits there.
* The current depth is a linear interpolation between section anchors (0, 2, 5, 8, 11, 14, 16, 17 m, and 18 m at the end of the page). It is formatted with `Intl.NumberFormat(..., { style: "unit", unit: "meter" })` in the active locale.

## Contrast verification

Contrast was calculated numerically, not judged by eye, using two scripts (kept outside this project):

1. **Rendered-pixel check.** It loads the page in Chromium with all text made transparent and takes a full-page screenshot. It then measures the WCAG ratio of every text run against every background pixel underneath it, including photos, gradients and card overlays. It was run at 360, 768, 1024 and 1440 px in both languages: 0 failures. The lowest ratio is 4.9:1, on the coral "Send request" button over the deepest zone.
2. **Token check.** It samples every section gradient at 64 points and composites each semi-transparent surface over it. The glass header, depth rail, capsule and buttons are tested against their worst possible background, from white to black. All pass at 4.5:1 for normal text and 3:1 for large text.

Coral `#FF7A59` reaches only about 2.3:1 as text on the light zones. So in the light and mid zones, prices and depth values sit on small coral chips with `#0B2A3C` text (5.8:1). Coral is used directly as text only for the large location depth numbers in the deep zone, where it passes 3:1.

## Liquid glass and fallbacks

* All buttons share one `.btn` component with `--primary` (coral glass), `--glass` (neutral) and `--on-dark` modifiers. Each glass surface is built from several layers:
  * a semi-transparent fill
  * `backdrop-filter: blur() saturate()`
  * a top-bright gradient border
  * an inner highlight and an inner shadow
  * a convex lens highlight
  * a cursor-following specular highlight (`--mx` / `--my`)
  * a single sheen on hover
  * a thin ripple on press
* **Refraction** (`feDisplacementMap` with a gradient displacement map in a data URI) is applied only to the hero's primary button and the header button.
  * Detection uses features only, never the user agent: `CSS.supports("backdrop-filter", "url(#…)")` plus `SVGFEDisplacementMapElement`.
  * The distortion lives on a separate feathered rim layer above the button. If an engine parses `backdrop-filter: url()` but cannot render it, that layer stays transparent, and the normal blur and saturate glass shows through unchanged.
* `prefers-reduced-transparency`, `prefers-contrast: more`, `prefers-reduced-motion` and missing `backdrop-filter` support each have dedicated overrides.

## Libraries

None. Everything is vanilla HTML, CSS and JavaScript. No i18n, animation or smooth-scroll library is used.

## Fonts

| Family | Use | Weights shipped | Source | Licence |
| --- | --- | --- | --- | --- |
| Sora | headings | 300, 400, 500, 600 | Google Fonts (variable font, Latin subset) — https://fonts.google.com/specimen/Sora | SIL Open Font License 1.1 |
| Manrope | body and interface | 400, 500, 600, 700 | Google Fonts (variable font, Latin subset) — https://fonts.google.com/specimen/Manrope | SIL Open Font License 1.1 |

The Latin-subset variable `.woff2` files were downloaded once at build time. Static instances of only the weights used were then generated with fontTools and saved as `.woff2`. Each file was checked to contain `ñ á é í ó ú ü Ñ Á É Í Ó Ú Ü ¿ ¡ € « »` and typographic punctuation. Fonts are loaded locally with `@font-face` and `font-display: swap`.

## Photography

All photos come from [Unsplash](https://unsplash.com) and are used under the [Unsplash License](https://unsplash.com/license) (free to use; attribution given here as a courtesy). They were resized to at most 2000 px wide, lightly colour-matched to the palette, and converted to WebP at quality 80, with smaller versions for the gallery. They illustrate the kind of Mediterranean diving described. Several were taken elsewhere (Greece, Türkiye, Tenerife, Marseille), and none show the fictional school.

| File(s) | Subject | Photographer | Source |
| --- | --- | --- | --- |
| hero-2000.webp, hero-1200.webp, og-image.jpg | Light rays over a Posidonia meadow | Benjamin L. Jones | https://unsplash.com/photos/8mPugU7M4F8 |
| hero-m-1000.webp | Sun rays in clear water, Parga (mobile hero) | Christina Spiliotopoulou | https://unsplash.com/photos/fkPDVWHikIs |
| split-1600.webp, split-800.webp | Split-level view of a rocky cove | Scorn Pion | https://unsplash.com/photos/5B2PeCYnwQI |
| tabarca-1000.webp, tabarca-600.webp | Aerial view of Tabarca Island | Emil Gabrovski | https://unsplash.com/photos/5tVZT1hiroU |
| instructor-lucia.webp | Portrait with mask and snorkel | JC Falcon | https://unsplash.com/photos/GRQLq31v6Oo |
| instructor-pablo.webp | Diver surfacing by a boat ladder, Marseille | Maël Balland | https://unsplash.com/photos/IsCWgZ604Yk |
| instructor-marta.webp | Swimmer climbing a boat ladder, Corfu | Andrea Giardini | https://unsplash.com/photos/Yr9DN6sLAEE |
| g-diver-rocks-*.webp | Diver over algae-covered rocks | Artists Eyes | https://unsplash.com/photos/nB-m_DxvCwE |
| g-posidonia-*.webp | Posidonia meadow with fish, Chalkidiki | Benjamin L. Jones | https://unsplash.com/photos/39SlEAlZEq8 |
| g-grouper-*.webp | Dusky grouper | Pascal van de Vendel | https://unsplash.com/photos/yXY16jjngpY |
| g-octopus-*.webp | Octopus on the seabed, La Herradura | dani grau | https://unsplash.com/photos/mzZHXETzU1A |
| g-wall-*.webp | Divers by a rock wall, Tenerife | Janesca | https://unsplash.com/photos/H_bgHzBaFfk |
| g-bream-*.webp | Sea bream over rocks, Calafat | Clovis Wood | https://unsplash.com/photos/Uxd46TfqGUc |
| g-diver-teal-*.webp | Diver in blue-green water, Heraklion | Adrien Delforge | https://unsplash.com/photos/yZrhORWUATg |
| g-diver-sand-*.webp | Diver over sand and rock, Tenerife | Janesca | https://unsplash.com/photos/yrJ1PLuUzDU |

The favicon and the map placeholder are original inline SVG.

## Notes

* `og:image` uses a relative path. Replace it with an absolute URL once the site has a domain.
* The privacy policy opens in a dialog. Its contact route is the fictional contact details on the page, so replace those before using the site for a real business.
