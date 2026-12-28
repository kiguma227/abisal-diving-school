const TIME_ZONE = "Europe/Madrid";
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const RETENTION = 90 * DAY - HOUR;
const IP_RETENTION = 23 * HOUR;
const DUPLICATE_WINDOW = DAY;
const RATE_WINDOW = HOUR;
const RATE_LIMIT = 5;
const MAX_BODY_BYTES = 8192;
const MAX_NAME = 80;
const MAX_PHONE = 30;
const MAX_COMMENT = 1000;
const BATCH_SIZE = 10;
const UPDATE_RETENTION = 2 * DAY;
const SYNC_RETRY = 5 * MINUTE;
const REMINDER_AFTER = 2 * HOUR;
const DAY_START = 9;
const DAY_END = 20;
const TELEGRAM_TIMEOUT = 10000;

const COURSES = {
  try: "Пробное погружение",
  open: "Open Water",
  advanced: "Advanced",
  certified: "Погружение для сертифицированных дайверов"
};

const EXPERIENCE = {
  none: "Без опыта",
  try: "Было пробное погружение",
  certified: "Есть сертификат"
};

const LANGUAGES = { es: "испанский", en: "английский" };

const NEW_STATUS = "новая";

const ACTIONS = {
  taken: { label: "Взял", status: "взял" },
  callback: { label: "Перезвонить", status: "перезвонить" },
  refused: { label: "Отказ", status: "отказ" }
};

function allowedOrigins(env) {
  return String(env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function reply(status, body, origin) {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    Vary: "Origin"
  };
  if (origin) headers["Access-Control-Allow-Origin"] = origin;
  return new Response(JSON.stringify(body), { status, headers });
}

function preflight(origin) {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "86400",
      Vary: "Origin"
    }
  });
}

function singleLine(value) {
  return typeof value === "string" ? value.replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, " ").trim() : "";
}

function multiLine(value) {
  if (typeof value !== "string") return "";
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/[^\P{Cc}\n\t]/gu, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function alicanteTime(now) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23"
  }).formatToParts(new Date(now));
  const pick = (type) => parts.find((part) => part.type === type).value;
  return { date: `${pick("year")}-${pick("month")}-${pick("day")}`, hour: Number(pick("hour")) };
}

function parseDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof value === "string" ? value : "");
  if (!match) return null;
  const date = new Date(`${value}T12:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return null;
  return date;
}

export function validate(input, now) {
  const errors = {};
  const booking = {
    id: typeof input.id === "string" ? input.id.toLowerCase() : "",
    course: input.course,
    date: input.date,
    people: input.people,
    experience: input.experience,
    name: singleLine(input.name),
    phone: singleLine(input.phone),
    comment: multiLine(input.comment),
    lang: Object.hasOwn(LANGUAGES, input.lang) ? input.lang : "es"
  };

  if (typeof booking.course !== "string" || !Object.hasOwn(COURSES, booking.course)) errors.course = "course";

  const date = parseDate(booking.date);
  if (!date) errors.date = "dateRequired";
  else if (booking.date < alicanteTime(now).date) errors.date = "datePast";
  else if (date.getUTCDay() === 1) errors.date = "dateMonday";

  if (!Number.isInteger(booking.people) || booking.people < 1 || booking.people > 4) errors.people = "people";

  if (typeof booking.experience !== "string" || !Object.hasOwn(EXPERIENCE, booking.experience)) {
    errors.experience = "experience";
  }

  if (booking.name.length < 2) errors.name = "name";
  else if (booking.name.length > MAX_NAME) errors.name = "nameLong";

  const digits = booking.phone.replace(/\D/g, "");
  if (
    booking.phone.length > MAX_PHONE ||
    !/^[+()\d\s.-]+$/.test(booking.phone) ||
    digits.length < 9 ||
    digits.length > 15
  ) {
    errors.phone = "phone";
  }

  if (booking.comment.length > MAX_COMMENT) errors.comment = "commentLong";
  if (input.privacy !== true) errors.privacy = "privacy";

  const validId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(booking.id);
  return { booking, errors, validId };
}

async function keyedHash(env, value) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(env.HASH_KEY),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(value));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function save(env, booking, ip, now) {
  const fingerprint = await keyedHash(
    env,
    JSON.stringify([
      "booking",
      booking.course,
      booking.date,
      booking.people,
      booking.experience,
      booking.name.toLowerCase(),
      booking.phone.replace(/\D/g, ""),
      booking.comment
    ])
  );
  const ipHash = await keyedHash(env, `ip:${ip}`);

  const inserted = await env.DB.prepare(
    `INSERT INTO bookings
       (id, fingerprint, ip_hash, course, dive_date, people, experience, name, phone, comment, lang, created_at, next_attempt_at)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12
     WHERE NOT EXISTS (SELECT 1 FROM bookings WHERE fingerprint = ?2 AND created_at > ?13)
       AND (SELECT COUNT(*) FROM bookings WHERE ip_hash = ?3 AND created_at > ?14) < ?15
     ON CONFLICT (id) DO NOTHING`
  )
    .bind(
      booking.id,
      fingerprint,
      ipHash,
      booking.course,
      booking.date,
      booking.people,
      booking.experience,
      booking.name,
      booking.phone,
      booking.comment,
      booking.lang,
      now,
      now - DUPLICATE_WINDOW,
      now - RATE_WINDOW,
      RATE_LIMIT
    )
    .run();

  if (inserted.meta.changes > 0) return "saved";

  const existing = await env.DB.prepare(
    "SELECT id, fingerprint FROM bookings WHERE id = ?1 OR (fingerprint = ?2 AND created_at > ?3)"
  )
    .bind(booking.id, fingerprint, now - DUPLICATE_WINDOW)
    .all();

  if (existing.results.some((row) => row.fingerprint === fingerprint)) return "duplicate";
  if (existing.results.length) return "conflict";
  return "limited";
}

function escapeHtml(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function formatMoment(value) {
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: TIME_ZONE,
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).format(new Date(value));
}

export function formatMessage(row) {
  const diveDate = new Intl.DateTimeFormat("ru-RU", {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
  }).format(new Date(`${row.dive_date}T12:00:00Z`));
  const changed = row.status_changed_at ? ` (${formatMoment(row.status_changed_at)})` : "";

  const line = (label, value) => `<b>${label}:</b> ${escapeHtml(value)}`;
  return [
    "<b>Заявка с сайта</b>",
    line("Статус", `${row.status}${changed}`),
    "",
    line("Курс", COURSES[row.course] || row.course),
    line("Желаемая дата", diveDate),
    line("Участники", row.people),
    line("Опыт", EXPERIENCE[row.experience] || row.experience),
    "",
    line("Имя", row.name),
    line("Телефон", row.phone),
    line("Комментарий", row.comment || "нет"),
    "",
    line("Язык страницы", LANGUAGES[row.lang] || row.lang),
    line("Получена", `${formatMoment(row.created_at)} (время Аликанте)`),
    line("Номер", row.id.slice(0, 8))
  ].join("\n");
}

function messageBody(row, chatId) {
  return {
    chat_id: chatId,
    text: formatMessage(row),
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    reply_markup: {
      inline_keyboard: [
        Object.entries(ACTIONS).map(([code, action]) => ({
          text: action.label,
          callback_data: `s:${code}:${row.id}`
        }))
      ]
    }
  };
}

async function logError(env, source, detail, bookingId = null) {
  console.error(source, detail);
  try {
    await env.DB.prepare("INSERT INTO errors (source, detail, booking_id) VALUES (?1, ?2, ?3)")
      .bind(source, String(detail).slice(0, 300), bookingId)
      .run();
  } catch {
    console.error("error_log_unavailable");
  }
}

function describe(error) {
  return error instanceof Error ? `${error.name}: ${error.message}` : "unknown";
}

async function telegram(env, method, payload) {
  const base = env.TELEGRAM_API || "https://api.telegram.org";
  try {
    const response = await fetch(`${base}/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(TELEGRAM_TIMEOUT)
    });
    const data = await response.json().catch(() => null);
    if (response.ok && data && data.ok === true) return { ok: true, result: data.result };
    return {
      ok: false,
      status: response.status,
      description: String((data && data.description) || ""),
      error: `telegram_${response.status}`,
      retryAfter: Number(data && data.parameters && data.parameters.retry_after) || 0
    };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      description: "",
      error: error && error.name === "TimeoutError" ? "timeout" : "network",
      retryAfter: 0
    };
  }
}

async function readSetting(env, key) {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = ?1").bind(key).first();
  return row ? row.value : null;
}

async function writeSetting(env, key, value) {
  await env.DB.prepare(
    "INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = excluded.value"
  )
    .bind(key, String(value))
    .run();
}

async function deliver(env, id, chatId) {
  const now = Date.now();
  const row = await env.DB.prepare(
    `UPDATE bookings
        SET attempts = attempts + 1,
            next_attempt_at = ?2 + MIN(${30 * MINUTE}, ${MINUTE} * (1 << MIN(attempts, 5)))
      WHERE id = ?1 AND delivered_at IS NULL AND next_attempt_at <= ?2
      RETURNING *`
  )
    .bind(id, now)
    .first();
  if (!row) return;

  const sent = await telegram(env, "sendMessage", messageBody(row, chatId));

  if (sent.ok) {
    await env.DB.prepare(
      `UPDATE bookings
          SET delivered_at = ?2, last_error = NULL, message_id = ?3, message_status = ?4, next_attempt_at = ?2
        WHERE id = ?1`
    )
      .bind(id, Date.now(), sent.result.message_id, row.status)
      .run();
    return;
  }

  const retryAt = Math.max(row.next_attempt_at, Date.now() + sent.retryAfter * 1000);
  await env.DB.prepare("UPDATE bookings SET last_error = ?2, next_attempt_at = ?3 WHERE id = ?1")
    .bind(id, sent.error, retryAt)
    .run();
  await logError(env, "send_message", `${sent.error} ${sent.description}`.trim(), id);
}

async function deliverNew(env, id) {
  const chatId = await readSetting(env, "chat_id");
  if (chatId) await deliver(env, id, chatId);
}

async function ensureWebhook(env) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_WEBHOOK_SECRET || !env.PUBLIC_URL) return;
  const url = `${env.PUBLIC_URL}/telegram`;
  const marker = await keyedHash(env, `webhook:${url}:${env.TELEGRAM_WEBHOOK_SECRET}:${env.TELEGRAM_BOT_TOKEN}`);
  if ((await readSetting(env, "webhook")) === marker) return;

  const result = await telegram(env, "setWebhook", {
    url,
    secret_token: env.TELEGRAM_WEBHOOK_SECRET,
    allowed_updates: ["message", "callback_query"],
    max_connections: 1
  });
  if (result.ok) await writeSetting(env, "webhook", marker);
  else await logError(env, "set_webhook", `${result.error} ${result.description}`.trim());
}

async function linkChat(env, message) {
  if (!env.LINK_CODE || message.chat.type !== "private" || message.text !== `/start ${env.LINK_CODE}`) return;
  const linked = await env.DB.prepare(
    "INSERT INTO settings (key, value) VALUES ('chat_id', ?1) ON CONFLICT (key) DO NOTHING"
  )
    .bind(String(message.chat.id))
    .run();
  if (!linked.meta.changes) return;
  await telegram(env, "sendMessage", {
    chat_id: message.chat.id,
    text: "Готово. Новые заявки с сайта Abisal будут приходить в этот чат."
  });
}

async function syncMessage(env, id, chatId) {
  for (let round = 0; round < 3; round += 1) {
    const row = await env.DB.prepare(
      "SELECT * FROM bookings WHERE id = ?1 AND message_id IS NOT NULL AND message_status IS NOT status"
    )
      .bind(id)
      .first();
    if (!row) return;

    const edited = await telegram(env, "editMessageText", { ...messageBody(row, chatId), message_id: row.message_id });
    const unchanged = edited.status === 400 && edited.description.includes("message is not modified");
    if (!edited.ok && !unchanged) {
      await logError(env, "edit_message", `${edited.error} ${edited.description}`.trim(), id);
      if (edited.status !== 400) {
        await env.DB.prepare("UPDATE bookings SET next_attempt_at = ?2 WHERE id = ?1")
          .bind(id, Date.now() + Math.max(SYNC_RETRY, edited.retryAfter * 1000))
          .run();
        return;
      }
    }
    await env.DB.prepare("UPDATE bookings SET message_status = ?2 WHERE id = ?1 AND message_id = ?3")
      .bind(id, row.status, row.message_id)
      .run();
  }
}

async function syncPending(env, chatId) {
  const pending = await env.DB.prepare(
    `SELECT id FROM bookings
      WHERE message_id IS NOT NULL AND message_status IS NOT status AND next_attempt_at <= ?1
      ORDER BY next_attempt_at LIMIT ?2`
  )
    .bind(Date.now(), BATCH_SIZE)
    .all();
  for (const row of pending.results) await syncMessage(env, row.id, chatId);
}

function formatReminder(row) {
  const line = (label, value) => `<b>${label}:</b> ${escapeHtml(value)}`;
  return [
    "<b>Напоминание: заявка ждёт больше 2 часов</b>",
    line("Имя", row.name),
    line("Телефон", row.phone),
    line("Курс", COURSES[row.course] || row.course),
    line("Получена", formatMoment(row.created_at)),
    line("Номер", row.id.slice(0, 8))
  ].join("\n");
}

async function sendReminders(env, chatId, now) {
  const { hour } = alicanteTime(now);
  if (hour < DAY_START || hour >= DAY_END) return;

  const waiting = `status = 'новая' AND reminded_at IS NULL AND message_id IS NOT NULL
    AND created_at <= ?1 AND next_attempt_at <= ?2`;
  const due = await env.DB.prepare(`SELECT id FROM bookings WHERE ${waiting} ORDER BY created_at LIMIT ?3`)
    .bind(now - REMINDER_AFTER, now, BATCH_SIZE)
    .all();

  for (const { id } of due.results) {
    const row = await env.DB.prepare(`UPDATE bookings SET reminded_at = ?2 WHERE ${waiting} AND id = ?3 RETURNING *`)
      .bind(now - REMINDER_AFTER, now, id)
      .first();
    if (!row) continue;

    const sent = await telegram(env, "sendMessage", {
      chat_id: chatId,
      text: formatReminder(row),
      parse_mode: "HTML",
      reply_parameters: { message_id: row.message_id, allow_sending_without_reply: true }
    });
    if (sent.ok) continue;
    if (sent.status) {
      await env.DB.prepare("UPDATE bookings SET reminded_at = NULL, next_attempt_at = ?2 WHERE id = ?1")
        .bind(id, now + Math.max(SYNC_RETRY, sent.retryAfter * 1000))
        .run();
    }
    await logError(env, "send_reminder", `${sent.error} ${sent.description}`.trim(), id);
  }
}

function shiftDate(date, days) {
  return new Date(Date.parse(`${date}T12:00:00Z`) + days * DAY).toISOString().slice(0, 10);
}

function formatReport(first, last, rows) {
  const period = new Intl.DateTimeFormat("ru-RU", {
    timeZone: "UTC",
    day: "numeric",
    month: "long",
    year: "numeric"
  }).formatRange(new Date(`${first}T12:00:00Z`), new Date(`${last}T12:00:00Z`));
  const statuses = [NEW_STATUS, ...Object.values(ACTIONS).map((action) => action.status)];
  return [
    "<b>Отчёт по заявкам за неделю</b>",
    period,
    "",
    `<b>Всего заявок:</b> ${rows.length}`,
    ...statuses.map((status) => `<b>${status}:</b> ${rows.filter((row) => row.status === status).length}`)
  ].join("\n");
}

async function sendReport(env, chatId, now) {
  const { date: today, hour } = alicanteTime(now);
  if (new Date(`${today}T12:00:00Z`).getUTCDay() !== 1 || hour < DAY_START) return;
  if (new Date(now).getUTCMinutes() % 5 !== 0) return;

  const claimed = await env.DB.prepare(
    `INSERT INTO settings (key, value) VALUES ('last_report', ?1)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value WHERE value < excluded.value`
  )
    .bind(today)
    .run();
  if (!claimed.meta.changes) return;

  const release = () =>
    env.DB.prepare("DELETE FROM settings WHERE key = 'last_report' AND value = ?1").bind(today).run();
  const first = shiftDate(today, -7);
  const last = shiftDate(today, -1);
  let text;
  try {
    const recent = await env.DB.prepare("SELECT status, created_at FROM bookings WHERE created_at > ?1")
      .bind(now - 9 * DAY)
      .all();
    text = formatReport(
      first,
      last,
      recent.results.filter((row) => {
        const { date } = alicanteTime(row.created_at);
        return date >= first && date <= last;
      })
    );
  } catch (error) {
    await release();
    throw error;
  }

  const sent = await telegram(env, "sendMessage", { chat_id: chatId, text, parse_mode: "HTML" });
  if (sent.ok) return;
  if (sent.status) await release();
  await logError(env, "send_report", `${sent.error} ${sent.description}`.trim());
}

async function changeStatus(env, updateId, id, status, messageId) {
  const now = Date.now();
  const fresh = "NOT EXISTS (SELECT 1 FROM telegram_updates WHERE update_id = ?1)";
  const [changed] = await env.DB.batch([
    env.DB.prepare(
      `UPDATE bookings SET status = ?3, status_changed_at = ?4 WHERE id = ?2 AND status <> ?3 AND ${fresh}`
    ).bind(updateId, id, status, now),
    env.DB.prepare(
      `UPDATE bookings
          SET message_id = ?3, message_status = NULL, delivered_at = COALESCE(delivered_at, ?4)
        WHERE id = ?2 AND message_id IS NOT ?3 AND ${fresh}`
    ).bind(updateId, id, messageId, now),
    env.DB.prepare(
      "INSERT INTO telegram_updates (update_id, created_at) VALUES (?1, ?2) ON CONFLICT (update_id) DO NOTHING"
    ).bind(updateId, now)
  ]);
  if (changed.meta.changes) return `Статус: ${status}`;
  const row = await env.DB.prepare("SELECT status FROM bookings WHERE id = ?1").bind(id).first();
  return row ? `Статус уже: ${row.status}` : "Заявка не найдена: она удалена из базы";
}

async function handlePress(env, updateId, query) {
  const chatId = await readSetting(env, "chat_id");
  if (!chatId || !query.message || String(query.message.chat.id) !== chatId || String(query.from.id) !== chatId) return;

  const match = /^s:([a-z]+):([0-9a-f-]{36})$/.exec(query.data || "");
  if (!match || !Object.hasOwn(ACTIONS, match[1])) return;
  const id = match[2];

  const text = await changeStatus(env, updateId, id, ACTIONS[match[1]].status, query.message.message_id);
  const answered = await telegram(env, "answerCallbackQuery", { callback_query_id: query.id, text });
  if (!answered.ok && answered.status !== 400) {
    await logError(env, "answer_press", `${answered.error} ${answered.description}`.trim(), id);
  }
  await syncMessage(env, id, chatId);
}

async function handleTelegram(request, env) {
  if (request.method !== "POST") return reply(405, { ok: false });
  const received = request.headers.get("X-Telegram-Bot-Api-Secret-Token") || "";
  if (
    !env.TELEGRAM_WEBHOOK_SECRET ||
    (await keyedHash(env, received)) !== (await keyedHash(env, env.TELEGRAM_WEBHOOK_SECRET))
  ) {
    return reply(403, { ok: false });
  }

  const update = await request.json().catch(() => null);
  if (!update || !Number.isInteger(update.update_id)) return reply(200, { ok: true });
  try {
    if (update.callback_query) await handlePress(env, update.update_id, update.callback_query);
    else if (update.message) await linkChat(env, update.message);
  } catch (error) {
    await logError(env, "telegram_update", describe(error));
    return reply(500, { ok: false });
  }
  return reply(200, { ok: true });
}

async function deliverPending(env, chatId) {
  const pending = await env.DB.prepare(
    "SELECT id FROM bookings WHERE delivered_at IS NULL AND next_attempt_at <= ?1 ORDER BY created_at LIMIT ?2"
  )
    .bind(Date.now(), BATCH_SIZE)
    .all();
  for (const row of pending.results) await deliver(env, row.id, chatId);
}

async function cleanUp(env, now) {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM bookings WHERE created_at < ?1").bind(now - RETENTION),
    env.DB.prepare("UPDATE bookings SET ip_hash = NULL WHERE ip_hash IS NOT NULL AND created_at < ?1").bind(
      now - IP_RETENTION
    ),
    env.DB.prepare("DELETE FROM telegram_updates WHERE created_at < ?1").bind(now - UPDATE_RETENTION),
    env.DB.prepare("DELETE FROM errors WHERE created_at < ?1").bind(new Date(now - RETENTION).toISOString())
  ]);
}

async function handleBooking(request, env, ctx, origin) {
  if (!/^application\/json\b/i.test(request.headers.get("Content-Type") || "")) {
    return reply(415, { ok: false, code: "unsupported" }, origin);
  }
  if (Number(request.headers.get("Content-Length")) > MAX_BODY_BYTES) {
    return reply(413, { ok: false, code: "too_large" }, origin);
  }
  const body = await request.arrayBuffer();
  if (body.byteLength > MAX_BODY_BYTES) return reply(413, { ok: false, code: "too_large" }, origin);

  let input = null;
  try {
    input = JSON.parse(new TextDecoder().decode(body));
  } catch {
    input = null;
  }
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return reply(400, { ok: false, code: "malformed" }, origin);
  }
  if (input.contact_ref) return reply(400, { ok: false, code: "rejected" }, origin);

  const now = Date.now();
  const { booking, errors, validId } = validate(input, now);
  if (Object.keys(errors).length) return reply(422, { ok: false, code: "invalid", fields: errors }, origin);
  if (!validId) return reply(400, { ok: false, code: "malformed" }, origin);

  const outcome = await save(env, booking, request.headers.get("CF-Connecting-IP") || "unknown", now);
  if (outcome === "limited") return reply(429, { ok: false, code: "limited" }, origin);
  if (outcome === "conflict") return reply(409, { ok: false, code: "conflict" }, origin);
  if (outcome === "saved") {
    ctx.waitUntil(
      deliverNew(env, booking.id).catch((error) => logError(env, "deliver", describe(error), booking.id))
    );
  }
  return reply(outcome === "saved" ? 201 : 200, { ok: true, duplicate: outcome === "duplicate" }, origin);
}

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname === "/telegram") return handleTelegram(request, env);
    if (pathname !== "/booking") return reply(404, { ok: false, code: "not_found" });

    const origin = request.headers.get("Origin");
    if (!origin || !allowedOrigins(env).includes(origin)) return reply(403, { ok: false, code: "forbidden" });
    if (request.method === "OPTIONS") return preflight(origin);
    if (request.method !== "POST") return reply(405, { ok: false, code: "method" }, origin);

    try {
      return await handleBooking(request, env, ctx, origin);
    } catch (error) {
      await logError(env, "booking", describe(error));
      return reply(500, { ok: false, code: "server" }, origin);
    }
  },

  async scheduled(controller, env) {
    const run = async (source, task) => {
      try {
        await task();
      } catch (error) {
        await logError(env, source, describe(error));
      }
    };
    await run("last_run", () => writeSetting(env, "last_run", new Date().toISOString()));
    await run("set_webhook", () => ensureWebhook(env));
    const now = controller.scheduledTime;
    let chatId = null;
    await run("read_chat", async () => {
      chatId = await readSetting(env, "chat_id");
    });
    if (chatId) {
      await run("deliver", () => deliverPending(env, chatId));
      await run("sync", () => syncPending(env, chatId));
      await run("reminders", () => sendReminders(env, chatId, now));
      await run("report", () => sendReport(env, chatId, now));
    }
    if (new Date(now).getUTCMinutes() % 10 === 0) {
      await run("clean_up", () => cleanUp(env, Date.now()));
    }
  }
};
