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
const TELEGRAM_TIMEOUT = 10000;

const COURSES = {
  try: "Try dive (Bautismo de buceo)",
  open: "Open Water",
  advanced: "Advanced (Avanzado)",
  certified: "Dive for certified divers"
};

const EXPERIENCE = {
  none: "Never dived",
  try: "Has done a try dive",
  certified: "Certified diver"
};

const LANGUAGES = { es: "Spanish", en: "English" };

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

function todayInAlicante(now) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date(now));
  const pick = (type) => parts.find((part) => part.type === type).value;
  return `${pick("year")}-${pick("month")}-${pick("day")}`;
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
  else if (booking.date < todayInAlicante(now)) errors.date = "datePast";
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

export function formatMessage(row) {
  const diveDate = new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
  }).format(new Date(`${row.dive_date}T12:00:00Z`));
  const received = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).format(new Date(row.created_at));

  const line = (label, value) => `<b>${label}:</b> ${escapeHtml(value)}`;
  return [
    "<b>New booking request</b>",
    "",
    line("Course", COURSES[row.course] || row.course),
    line("Preferred date", diveDate),
    line("Participants", row.people),
    line("Experience", EXPERIENCE[row.experience] || row.experience),
    "",
    line("Name", row.name),
    line("Phone", row.phone),
    line("Comment", row.comment || "None"),
    "",
    line("Page language", LANGUAGES[row.lang] || row.lang),
    line("Received", `${received} (Alicante time)`),
    line("Reference", row.id.slice(0, 8))
  ].join("\n");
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
      error: `telegram_${response.status}`,
      retryAfter: Number(data && data.parameters && data.parameters.retry_after) || 0
    };
  } catch (error) {
    return { ok: false, error: error && error.name === "TimeoutError" ? "timeout" : "network", retryAfter: 0 };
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

  const sent = await telegram(env, "sendMessage", {
    chat_id: chatId,
    text: formatMessage(row),
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true }
  });

  if (sent.ok) {
    await env.DB.prepare("UPDATE bookings SET delivered_at = ?2, last_error = NULL WHERE id = ?1")
      .bind(id, Date.now())
      .run();
    return;
  }

  const retryAt = Math.max(row.next_attempt_at, Date.now() + sent.retryAfter * 1000);
  await env.DB.prepare("UPDATE bookings SET last_error = ?2, next_attempt_at = ?3 WHERE id = ?1")
    .bind(id, sent.error, retryAt)
    .run();
}

async function deliverNew(env, id) {
  const chatId = await readSetting(env, "chat_id");
  if (chatId) await deliver(env, id, chatId);
}

async function linkChat(env) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.LINK_CODE) return null;
  const offset = Number(await readSetting(env, "update_offset")) || 0;
  const updates = await telegram(env, "getUpdates", { offset, limit: 100, timeout: 0, allowed_updates: ["message"] });
  if (!updates.ok) {
    await writeSetting(env, "link_error", updates.error);
    return null;
  }
  if (!updates.result.length) return null;

  const match = updates.result.find(
    ({ message }) => message && message.chat.type === "private" && message.text === `/start ${env.LINK_CODE}`
  );
  if (match) await writeSetting(env, "chat_id", match.message.chat.id);
  await writeSetting(env, "update_offset", updates.result[updates.result.length - 1].update_id + 1);
  if (!match) return null;

  const chatId = String(match.message.chat.id);
  await telegram(env, "sendMessage", {
    chat_id: chatId,
    text: "Connected. New booking requests from the Abisal website will arrive in this chat."
  });
  return chatId;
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
    )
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
  if (outcome === "saved") ctx.waitUntil(deliverNew(env, booking.id));
  return reply(outcome === "saved" ? 201 : 200, { ok: true, duplicate: outcome === "duplicate" }, origin);
}

export default {
  async fetch(request, env, ctx) {
    if (new URL(request.url).pathname !== "/booking") return reply(404, { ok: false, code: "not_found" });

    const origin = request.headers.get("Origin");
    if (!origin || !allowedOrigins(env).includes(origin)) return reply(403, { ok: false, code: "forbidden" });
    if (request.method === "OPTIONS") return preflight(origin);
    if (request.method !== "POST") return reply(405, { ok: false, code: "method" }, origin);

    try {
      return await handleBooking(request, env, ctx, origin);
    } catch (error) {
      console.error("booking_failed", error && error.name);
      return reply(500, { ok: false, code: "server" }, origin);
    }
  },

  async scheduled(controller, env) {
    await writeSetting(env, "last_run", new Date().toISOString());
    const chatId = (await readSetting(env, "chat_id")) || (await linkChat(env));
    if (chatId) await deliverPending(env, chatId);
    if (new Date(controller.scheduledTime).getUTCMinutes() % 10 === 0) await cleanUp(env, Date.now());
  }
};
