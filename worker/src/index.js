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
const MAX_PLACES = 50;
const SESSIONS_SHOWN = 30;
const SESSIONS_AHEAD = 366 * DAY;
const SESSIONS_ONLINE = 40;
const BOOKING_CLOSES = "18:00";
const PEOPLE_PER_MESSAGE = 15;
const COMMANDS_VERSION = 1;
const ADD_EXAMPLE = "/add 15.01.2027 09:30 8";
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
const CANCELLED = "отменена клиентом";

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
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(new Date(now));
  const pick = (type) => parts.find((part) => part.type === type).value;
  return {
    date: `${pick("year")}-${pick("month")}-${pick("day")}`,
    time: `${pick("hour")}:${pick("minute")}`,
    hour: Number(pick("hour"))
  };
}

function alicanteMoment(date, time) {
  const base = Date.parse(`${date}T${time}:00Z`);
  if (Number.isNaN(base)) return null;
  for (const offset of [1, 2]) {
    const moment = base - offset * HOUR;
    const local = alicanteTime(moment);
    if (local.date === date && local.time === time) return moment;
  }
  return null;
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
    lang: Object.hasOwn(LANGUAGES, input.lang) ? input.lang : "es",
    session: input.session === undefined ? null : input.session,
    time: null
  };

  if (typeof booking.course !== "string" || !Object.hasOwn(COURSES, booking.course)) errors.course = "course";

  const date = parseDate(booking.date);
  if (booking.session !== null) {
    if (!Number.isSafeInteger(booking.session) || booking.session < 1) errors.session = "sessionGone";
  } else if (!date) errors.date = "dateRequired";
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

function closingTime(startsAt) {
  return alicanteMoment(shiftDate(alicanteTime(startsAt).date, -1), BOOKING_CLOSES);
}

const TAKEN =
  "(SELECT COALESCE(SUM(people), 0) FROM bookings WHERE session_id = sessions.id AND status <> '" +
  `${CANCELLED}')`;

async function openSessions(env, now) {
  const { results } = await env.DB.prepare(
    `SELECT id, starts_at, places - ${TAKEN} AS free FROM sessions
      WHERE cancelled_at IS NULL AND starts_at > ?1 ORDER BY starts_at LIMIT ?2`
  )
    .bind(now, SESSIONS_ONLINE)
    .all();
  return results
    .filter((row) => closingTime(row.starts_at) > now)
    .map((row) => ({ id: row.id, startsAt: row.starts_at, free: Math.max(0, row.free) }));
}

async function attachSession(env, booking, now) {
  const row = await env.DB.prepare("SELECT starts_at FROM sessions WHERE id = ?1 AND cancelled_at IS NULL")
    .bind(booking.session)
    .first();
  if (!row || closingTime(row.starts_at) <= now) return false;
  const { date, time } = alicanteTime(row.starts_at);
  booking.date = date;
  booking.time = time;
  return true;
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
      booking.comment,
      ...(booking.session === null ? [] : [booking.session])
    ])
  );
  const ipHash = await keyedHash(env, `ip:${ip}`);

  const inserted = await env.DB.prepare(
    `INSERT INTO bookings
       (id, fingerprint, ip_hash, course, dive_date, people, experience, name, phone, comment, lang, created_at, next_attempt_at,
        session_id, dive_time)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12, ?16, ?17
     WHERE NOT EXISTS (SELECT 1 FROM bookings WHERE fingerprint = ?2 AND created_at > ?13 AND status <> '${CANCELLED}')
       AND (SELECT COUNT(*) FROM bookings WHERE ip_hash = ?3 AND created_at > ?14) < ?15
       AND (?16 IS NULL OR EXISTS (
         SELECT 1 FROM sessions WHERE id = ?16 AND cancelled_at IS NULL AND places - ${TAKEN} >= ?6
       ))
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
      RATE_LIMIT,
      booking.session,
      booking.time
    )
    .run();

  if (inserted.meta.changes > 0) return "saved";

  const existing = await env.DB.prepare(
    `SELECT id, fingerprint FROM bookings
      WHERE id = ?1 OR (fingerprint = ?2 AND created_at > ?3 AND status <> '${CANCELLED}')`
  )
    .bind(booking.id, fingerprint, now - DUPLICATE_WINDOW)
    .all();

  const same = existing.results.filter((row) => row.fingerprint === fingerprint);
  if (same.some((row) => row.id === booking.id)) return "repeated";
  if (same.length) return "duplicate";
  if (existing.results.length) return "conflict";
  if (booking.session === null) return "limited";

  const reason = await env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM bookings WHERE ip_hash = ?1 AND created_at > ?2) AS recent,
            EXISTS (SELECT 1 FROM sessions WHERE id = ?3 AND cancelled_at IS NULL) AS active`
  )
    .bind(ipHash, now - RATE_WINDOW, booking.session)
    .first();
  if (reason.recent >= RATE_LIMIT) return "limited";
  return reason.active ? "sessionFull" : "sessionGone";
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
    row.session_id ? "<b>Запись на погружение</b>" : "<b>Заявка с сайта</b>",
    line("Статус", `${row.status}${changed}`),
    "",
    line("Курс", COURSES[row.course] || row.course),
    row.session_id ? line("Погружение", `${diveDate} в ${row.dive_time}`) : line("Желаемая дата", diveDate),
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
      inline_keyboard:
        row.status === CANCELLED
          ? []
          : [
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
    if (sent.ok) {
      const saved = await env.DB.prepare("UPDATE bookings SET reminder_message_id = ?2 WHERE id = ?1")
        .bind(id, sent.result.message_id)
        .run();
      if (!saved.meta.changes) await queueRemoval(env, sent.result.message_id).run();
      continue;
    }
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
  const statuses = [NEW_STATUS, ...Object.values(ACTIONS).map((action) => action.status), CANCELLED];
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
    const recent = await env.DB.prepare(
      `SELECT status, created_at FROM bookings WHERE created_at > ?1
       UNION ALL SELECT ?2, received_at FROM refusals WHERE received_at > ?1`
    )
      .bind(now - 9 * DAY, ACTIONS.refused.status)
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

function queueRemoval(env, messageId) {
  return env.DB.prepare(
    "INSERT INTO message_removals (message_id) VALUES (?1) ON CONFLICT (message_id) DO NOTHING"
  ).bind(messageId);
}

async function removeMessages(env, chatId) {
  const now = Date.now();
  const due = await env.DB.prepare("SELECT message_id FROM message_removals WHERE next_attempt_at <= ?1 LIMIT ?2")
    .bind(now, BATCH_SIZE)
    .all();
  for (const { message_id: messageId } of due.results) {
    let result = await telegram(env, "deleteMessage", { chat_id: chatId, message_id: messageId });
    if (result.status === 400) {
      result = await telegram(env, "editMessageText", {
        chat_id: chatId,
        message_id: messageId,
        text: "Заявка удалена."
      });
    }
    if (result.ok || result.status === 400) {
      await env.DB.prepare("DELETE FROM message_removals WHERE message_id = ?1").bind(messageId).run();
      continue;
    }
    await env.DB.prepare("UPDATE message_removals SET next_attempt_at = ?2 WHERE message_id = ?1")
      .bind(messageId, now + Math.max(SYNC_RETRY, result.retryAfter * 1000))
      .run();
    await logError(env, "remove_message", `${result.error} ${result.description}`.trim());
  }
}

async function refuse(env, id, messageId) {
  const results = await env.DB.batch([
    env.DB.prepare("INSERT INTO refusals (received_at) SELECT created_at FROM bookings WHERE id = ?1").bind(id),
    env.DB.prepare(
      `INSERT INTO message_removals (message_id)
       SELECT message_id FROM bookings WHERE id = ?1 AND message_id IS NOT NULL
       UNION SELECT reminder_message_id FROM bookings WHERE id = ?1 AND reminder_message_id IS NOT NULL
       ON CONFLICT (message_id) DO NOTHING`
    ).bind(id),
    queueRemoval(env, messageId),
    env.DB.prepare("DELETE FROM bookings WHERE id = ?1").bind(id)
  ]);
  return results[3].meta.changes ? "Отказ: заявка удалена" : "Заявка уже удалена";
}

async function handleRefusal(env, chatId, query, step, id) {
  const messageId = query.message.message_id;
  const row = await env.DB.prepare("SELECT * FROM bookings WHERE id = ?1").bind(id).first();
  if (step === "delete" || !row) {
    const text = await refuse(env, id, messageId);
    await send(env, "answer_press", "answerCallbackQuery", { callback_query_id: query.id, text });
    await removeMessages(env, chatId);
    return;
  }

  const body = messageBody(row, chatId);
  let text = "Заявка не удалена";
  if (row.status === CANCELLED) {
    text = `Статус уже: ${row.status}`;
  } else if (step === "refused") {
    text = "Подтвердите удаление";
    body.text += "\n\n<b>Удалить эту заявку? Вернуть её будет нельзя.</b>";
    body.reply_markup = {
      inline_keyboard: [
        [
          { text: "Да, удалить", callback_data: `s:delete:${id}` },
          { text: "Назад", callback_data: `s:keep:${id}` }
        ]
      ]
    };
  }
  await send(env, "answer_press", "answerCallbackQuery", { callback_query_id: query.id, text });
  await send(env, "refusal_question", "editMessageText", { ...body, message_id: messageId });
}

async function changeStatus(env, updateId, id, status, messageId) {
  const now = Date.now();
  const fresh = "NOT EXISTS (SELECT 1 FROM telegram_updates WHERE update_id = ?1)";
  const [changed] = await env.DB.batch([
    env.DB.prepare(
      `UPDATE bookings SET status = ?3, status_changed_at = ?4 WHERE id = ?2 AND status <> ?3 AND status <> '${CANCELLED}' AND ${fresh}`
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

async function send(env, source, method, payload) {
  const result = await telegram(env, method, payload);
  const expected = result.status === 400 && (method === "answerCallbackQuery" || result.description.includes("not modified"));
  if (!result.ok && !expected) await logError(env, source, `${result.error} ${result.description}`.trim());
}

function formatSession(startsAt) {
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: TIME_ZONE,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).format(new Date(startsAt));
}

async function sessionList(env, now) {
  const { results } = await env.DB.prepare(
    `SELECT id, starts_at, places, places - ${TAKEN} AS free FROM sessions
      WHERE cancelled_at IS NULL AND starts_at > ?1 ORDER BY starts_at LIMIT ?2`
  )
    .bind(now, SESSIONS_SHOWN + 1)
    .all();
  if (!results.length) return { text: `Погружений пока нет.\nДобавить: ${ADD_EXAMPLE}` };

  const shown = results.slice(0, SESSIONS_SHOWN);
  const lines = shown.map((row) => `${formatSession(row.starts_at)}. Свободно: ${row.free} из ${row.places}`);
  if (results.length > shown.length) lines.push(`Показаны ближайшие ${SESSIONS_SHOWN}.`);
  return {
    text: ["Ближайшие погружения:", ...lines].join("\n\n"),
    reply_markup: {
      inline_keyboard: shown.map((row) => [
        { text: `${formatMoment(row.starts_at)}: отменить всё`, callback_data: `c:ask:${row.id}` }
      ])
    }
  };
}

async function addSession(env, updateId, args, now) {
  const match = /^(\d{1,2})\.(\d{1,2})\.(\d{4})\s+(\d{1,2}):(\d{2})\s+(\d{1,3})$/.exec(args);
  if (!match) return `Напишите дату, время и число мест, например:\n${ADD_EXAMPLE}`;
  const [, day, month, year, hours, minutes, places] = match;
  const date = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  const calendar = parseDate(date);
  const startsAt = calendar && alicanteMoment(date, `${hours.padStart(2, "0")}:${minutes}`);
  if (!startsAt) return "Такой даты или времени не существует. Проверьте и отправьте ещё раз.";
  if (startsAt <= now) return "Это время уже прошло. Укажите будущую дату.";
  if (startsAt > now + SESSIONS_AHEAD) return "Погружение можно добавить не больше чем на год вперёд.";
  if (calendar.getUTCDay() === 1) return "По понедельникам школа закрыта. Выберите другой день.";
  if (Number(places) < 1 || Number(places) > MAX_PLACES) return `Число мест должно быть от 1 до ${MAX_PLACES}.`;

  await env.DB.prepare(
    "INSERT INTO sessions (starts_at, places, update_id, created_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT DO NOTHING"
  )
    .bind(startsAt, Number(places), updateId, now)
    .run();
  const added = await env.DB.prepare("SELECT id FROM sessions WHERE update_id = ?1").bind(updateId).first();
  const closed = closingTime(startsAt) <= now ? "\nЗапись на сайте для него уже закрыта: она идёт до 18:00 накануне." : "";
  return added
    ? `Погружение добавлено: ${formatSession(startsAt)}. Мест: ${Number(places)}${closed}`
    : `На это время погружение уже есть: ${formatSession(startsAt)}`;
}

async function handleMessage(env, updateId, message) {
  const chatId = await readSetting(env, "chat_id");
  if (!chatId) return linkChat(env, message);
  if (String(message.chat.id) !== chatId || !message.from || String(message.from.id) !== chatId) return;

  const match = /^\/([a-z]+)(?:@\w+)?(?:\s+([\s\S]*))?$/i.exec(message.text || "");
  if (!match) return;
  const now = Date.now();
  let answer = {
    text: `Команды:\n${ADD_EXAMPLE} — добавить погружение (дата, время, число мест)\n/sessions — список и отмена погружений`
  };
  if (match[1].toLowerCase() === "add") {
    answer = { text: await addSession(env, updateId, (match[2] || "").trim(), now) };
  } else if (match[1].toLowerCase() === "sessions") {
    answer = await sessionList(env, now);
  }
  await send(env, "answer_command", "sendMessage", { chat_id: chatId, ...answer });
}

function whatsappNumber(phone) {
  const digits = phone.replace(/\D/g, "");
  if (phone.trim().startsWith("+")) return digits;
  if (digits.startsWith("00")) return digits.slice(2);
  if (/^[6-9]\d{8}$/.test(digits)) return `34${digits}`;
  return digits.length > 9 && !digits.startsWith("0") ? digits : null;
}

const WHATSAPP_TEXTS = {
  es: {
    locale: "es-ES",
    reminder: (row, date, time) =>
      `Hola, ${row.name}: te escribimos de Abisal, la escuela de buceo de Alicante. Te recordamos tu inmersión del ${date}, a las ${time}, para ${row.people} ${row.people === 1 ? "persona" : "personas"}. Si no puedes venir, avísanos, por favor.`,
    cancelled: (row, date, time) =>
      `Hola, ${row.name}: te escribimos de Abisal, la escuela de buceo de Alicante. Lo sentimos, pero hemos tenido que cancelar la inmersión del ${date}, a las ${time}. Si quieres, buscamos otra fecha para ti.`
  },
  en: {
    locale: "en-GB",
    reminder: (row, date, time) =>
      `Hello ${row.name}, this is Abisal, the diving school in Alicante. This is a reminder of your dive on ${date} at ${time}, for ${row.people} ${row.people === 1 ? "person" : "people"}. If you can't come, please let us know.`,
    cancelled: (row, date, time) =>
      `Hello ${row.name}, this is Abisal, the diving school in Alicante. We're sorry, but we've had to cancel the dive on ${date} at ${time}. If you'd like, we can find another date for you.`
  }
};

function whatsappLink(row, kind) {
  const number = whatsappNumber(row.phone);
  if (!number) return null;
  const texts = WHATSAPP_TEXTS[row.lang] || WHATSAPP_TEXTS.es;
  const date = new Intl.DateTimeFormat(texts.locale, {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long"
  }).format(new Date(`${row.dive_date}T12:00:00Z`));
  const text = texts[kind](row, date, row.dive_time).toWellFormed();
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}

function peopleMessage(chatId, heading, rows, kind) {
  const linked = rows.map((row) => ({ row, url: whatsappLink(row, kind) }));
  return {
    chat_id: chatId,
    text: [
      ...heading,
      ...linked.map(({ row, url }) =>
        [
          `${row.name}, ${row.phone}, человек: ${row.people}`,
          `${COURSES[row.course] || row.course}. ${EXPERIENCE[row.experience] || row.experience}. Статус: ${row.status}`,
          ...(url ? [] : ["Номер без кода страны, кнопки WhatsApp нет"])
        ].join("\n")
      )
    ].join("\n\n"),
    link_preview_options: { is_disabled: true },
    reply_markup: {
      inline_keyboard: linked.filter(({ url }) => url).map(({ row, url }) => [{ text: `WhatsApp: ${row.name}`, url }])
    }
  };
}

async function bookedPeople(env, id, after) {
  const { results } = await env.DB.prepare(
    `SELECT rowid AS position, name, phone, people, course, experience, status, lang, dive_date, dive_time
       FROM bookings WHERE session_id = ?1 AND status <> '${CANCELLED}' AND rowid > ?2 ORDER BY rowid LIMIT ?3`
  )
    .bind(id, after, PEOPLE_PER_MESSAGE + 1)
    .all();
  return { rows: results.slice(0, PEOPLE_PER_MESSAGE), more: results.length > PEOPLE_PER_MESSAGE };
}

async function sendCancelledPeople(env, chatId, id, startsAt) {
  let after = 0;
  let more = true;
  while (more) {
    const page = await bookedPeople(env, id, after);
    if (!page.rows.length) return;
    const heading = [
      `Погружение отменено: ${formatSession(startsAt)}`,
      "Сообщите этим людям, сайт их не уведомляет. Кнопка откроет WhatsApp с готовым сообщением."
    ];
    await send(env, "cancelled_people", "sendMessage", peopleMessage(chatId, heading, page.rows, "cancelled"));
    after = page.rows.at(-1).position;
    more = page.more;
  }
}

async function sendSessionList(env, chatId, session, now) {
  const claimed = await env.DB.prepare(
    `UPDATE sessions SET list_next_at = ?2
      WHERE id = ?1 AND list_sent_at IS NULL AND list_next_at <= ?3 AND cancelled_at IS NULL
      RETURNING list_after, places, places - ${TAKEN} AS free`
  )
    .bind(session.id, now + SYNC_RETRY, now)
    .first();
  if (!claimed) return;

  let after = claimed.list_after;
  let more = true;
  while (more) {
    const page = await bookedPeople(env, session.id, after);
    const heading = [
      `Список на погружение: ${formatSession(session.starts_at)}`,
      after ? "Продолжение списка" : `Записано человек: ${claimed.places - claimed.free} из ${claimed.places}`
    ];
    if (page.rows.length) heading.push("Кнопка откроет WhatsApp с готовым напоминанием.");
    if (page.rows.length || !after) {
      const sent = await telegram(env, "sendMessage", peopleMessage(chatId, heading, page.rows, "reminder"));
      if (!sent.ok) {
        await env.DB.prepare("UPDATE sessions SET list_next_at = ?2 WHERE id = ?1")
          .bind(session.id, now + Math.max(SYNC_RETRY, sent.retryAfter * 1000))
          .run();
        await logError(env, "session_list_send", `${sent.error} ${sent.description}`.trim());
        return;
      }
    }
    if (page.rows.length) {
      after = page.rows.at(-1).position;
      await env.DB.prepare("UPDATE sessions SET list_after = ?2 WHERE id = ?1").bind(session.id, after).run();
    }
    more = page.more;
  }
  await env.DB.prepare("UPDATE sessions SET list_sent_at = ?2 WHERE id = ?1").bind(session.id, now).run();
}

async function sendSessionLists(env, chatId, now) {
  const { results } = await env.DB.prepare(
    `SELECT id, starts_at, created_at FROM sessions
      WHERE cancelled_at IS NULL AND list_sent_at IS NULL AND list_next_at <= ?1 AND starts_at > ?1 AND starts_at < ?2
      ORDER BY starts_at LIMIT ?3`
  )
    .bind(now, now + 2 * DAY, BATCH_SIZE)
    .all();
  for (const session of results) {
    const closes = closingTime(session.starts_at);
    if (closes <= now && session.created_at < closes) await sendSessionList(env, chatId, session, now);
  }
}

async function handleSessionPress(env, chatId, query, action, id) {
  const now = Date.now();
  let toast = "";
  let view = null;
  let cancelled = null;
  if (action === "yes") {
    cancelled = await env.DB.prepare(
      "UPDATE sessions SET cancelled_at = ?2 WHERE id = ?1 AND cancelled_at IS NULL AND starts_at > ?2 RETURNING starts_at"
    )
      .bind(id, now)
      .first();
    toast = cancelled ? "Погружение отменено" : "Погружение уже отменено или прошло";
  } else if (action === "ask") {
    const row = await env.DB.prepare(
      `SELECT starts_at, ${TAKEN} AS taken FROM sessions WHERE id = ?1 AND cancelled_at IS NULL AND starts_at > ?2`
    )
      .bind(id, now)
      .first();
    if (row) {
      view = {
        text: `Отменить всё погружение: ${formatSession(row.starts_at)}?\nЗаписано человек: ${row.taken}\n\nЧтобы убрать только одного человека, нажмите «Отказ» под его записью.`,
        reply_markup: {
          inline_keyboard: [
            [
              { text: "Да, отменить всё", callback_data: `c:yes:${id}` },
              { text: "Нет", callback_data: `c:no:${id}` }
            ]
          ]
        }
      };
    } else {
      toast = "Погружение уже отменено или прошло";
    }
  }
  await send(env, "answer_press", "answerCallbackQuery", { callback_query_id: query.id, text: toast });
  await send(env, "session_list", "editMessageText", {
    chat_id: chatId,
    message_id: query.message.message_id,
    ...(view || (await sessionList(env, now)))
  });
  if (cancelled) await sendCancelledPeople(env, chatId, id, cancelled.starts_at);
}

async function handlePress(env, updateId, query) {
  const chatId = await readSetting(env, "chat_id");
  if (!chatId || !query.message || String(query.message.chat.id) !== chatId || String(query.from.id) !== chatId) return;

  const session = /^c:(ask|yes|no):(\d{1,15})$/.exec(query.data || "");
  if (session) return handleSessionPress(env, chatId, query, session[1], Number(session[2]));

  const match = /^s:([a-z]+):([0-9a-f-]{36})$/.exec(query.data || "");
  if (!match) return;
  const id = match[2];
  if (["refused", "delete", "keep"].includes(match[1])) return handleRefusal(env, chatId, query, match[1], id);
  if (!Object.hasOwn(ACTIONS, match[1])) return;

  const text = await changeStatus(env, updateId, id, ACTIONS[match[1]].status, query.message.message_id);
  await send(env, "answer_press", "answerCallbackQuery", { callback_query_id: query.id, text });
  await syncMessage(env, id, chatId);
}

async function ensureCommands(env, chatId) {
  const marker = `${chatId}:${COMMANDS_VERSION}`;
  if ((await readSetting(env, "commands")) === marker) return;
  const result = await telegram(env, "setMyCommands", {
    commands: [
      { command: "add", description: "Добавить погружение" },
      { command: "sessions", description: "Список погружений" }
    ],
    scope: { type: "chat", chat_id: Number(chatId) }
  });
  if (result.ok) await writeSetting(env, "commands", marker);
  else await logError(env, "set_commands", `${result.error} ${result.description}`.trim());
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
    else if (update.message) await handleMessage(env, update.update_id, update.message);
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
    env.DB.prepare("DELETE FROM bookings WHERE session_id IS NULL AND created_at < ?1").bind(now - RETENTION),
    env.DB.prepare("DELETE FROM bookings WHERE session_id IS NOT NULL AND dive_date <= ?1").bind(
      shiftDate(alicanteTime(now).date, -89)
    ),
    env.DB.prepare("UPDATE bookings SET ip_hash = NULL WHERE ip_hash IS NOT NULL AND created_at < ?1").bind(
      now - IP_RETENTION
    ),
    env.DB.prepare("DELETE FROM refusals WHERE received_at < ?1").bind(now - RETENTION),
    env.DB.prepare("DELETE FROM sessions WHERE starts_at < ?1").bind(now - RETENTION),
    env.DB.prepare("DELETE FROM telegram_updates WHERE created_at < ?1").bind(now - UPDATE_RETENTION),
    env.DB.prepare("DELETE FROM errors WHERE created_at < ?1").bind(new Date(now - RETENTION).toISOString())
  ]);
}

async function readInput(request, origin) {
  const refuseWith = (status, code) => ({ refusal: reply(status, { ok: false, code }, origin) });
  if (!/^application\/json\b/i.test(request.headers.get("Content-Type") || "")) return refuseWith(415, "unsupported");
  if (Number(request.headers.get("Content-Length")) > MAX_BODY_BYTES) return refuseWith(413, "too_large");
  const body = await request.arrayBuffer();
  if (body.byteLength > MAX_BODY_BYTES) return refuseWith(413, "too_large");

  let input = null;
  try {
    input = JSON.parse(new TextDecoder().decode(body));
  } catch {
    input = null;
  }
  if (!input || typeof input !== "object" || Array.isArray(input)) return refuseWith(400, "malformed");
  return { input };
}

async function cancelToken(env, id) {
  return id.replace(/-/g, "") + (await keyedHash(env, `cancel:${id}`)).slice(0, 32);
}

async function readCancelToken(env, token) {
  const match = /^([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})[0-9a-f]{32}$/.exec(
    typeof token === "string" ? token : ""
  );
  if (!match) return null;
  const id = match.slice(1).join("-");
  const expected = await cancelToken(env, id);
  return (await keyedHash(env, token)) === (await keyedHash(env, expected)) ? id : null;
}

function formatCancelNotice(row) {
  const line = (label, value) => `<b>${label}:</b> ${escapeHtml(value)}`;
  return [
    "<b>Клиент отменил запись</b>",
    line("Погружение", formatSession(alicanteMoment(row.dive_date, row.dive_time))),
    line("Имя", row.name),
    line("Телефон", row.phone),
    line("Освободилось мест", row.people),
    line("Номер", row.id.slice(0, 8))
  ].join("\n");
}

async function sendCancelNotice(env, id, chatId) {
  const now = Date.now();
  const row = await env.DB.prepare(
    "UPDATE bookings SET notice_at = ?2 WHERE id = ?1 AND notice_at IS NOT NULL AND notice_at <= ?3 RETURNING *"
  )
    .bind(id, now + SYNC_RETRY, now)
    .first();
  if (!row) return;
  const sent = await telegram(env, "sendMessage", {
    chat_id: chatId,
    text: formatCancelNotice(row),
    parse_mode: "HTML",
    ...(row.message_id && {
      reply_parameters: { message_id: row.message_id, allow_sending_without_reply: true }
    })
  });
  if (sent.ok) {
    await env.DB.prepare("UPDATE bookings SET notice_at = NULL WHERE id = ?1").bind(id).run();
    return;
  }
  if (sent.retryAfter * 1000 > SYNC_RETRY) {
    await env.DB.prepare("UPDATE bookings SET notice_at = ?2 WHERE id = ?1")
      .bind(id, now + sent.retryAfter * 1000)
      .run();
  }
  await logError(env, "cancel_notice", `${sent.error} ${sent.description}`.trim(), id);
}

async function sendCancelNotices(env, chatId) {
  const due = await env.DB.prepare(
    "SELECT id FROM bookings WHERE notice_at IS NOT NULL AND notice_at <= ?1 ORDER BY notice_at LIMIT ?2"
  )
    .bind(Date.now(), BATCH_SIZE)
    .all();
  for (const { id } of due.results) await sendCancelNotice(env, id, chatId);
}

async function announceCancellation(env, id) {
  const chatId = await readSetting(env, "chat_id");
  if (!chatId) return;
  await syncMessage(env, id, chatId);
  await sendCancelNotice(env, id, chatId);
}

async function handleCancel(request, env, ctx, origin) {
  const { input, refusal } = await readInput(request, origin);
  if (refusal) return refusal;
  const id = await readCancelToken(env, input.token);
  if (!id) return reply(200, { ok: true, state: "gone" }, origin);

  const now = Date.now();
  if (input.confirm === true) {
    const cancelled = await env.DB.prepare(
      `UPDATE bookings SET status = '${CANCELLED}', status_changed_at = ?2, notice_at = ?2
        WHERE id = ?1 AND status <> '${CANCELLED}'
          AND session_id IN (SELECT id FROM sessions WHERE cancelled_at IS NULL AND starts_at > ?2)`
    )
      .bind(id, now)
      .run();
    if (cancelled.meta.changes) {
      ctx.waitUntil(
        announceCancellation(env, id).catch((error) => logError(env, "announce_cancel", describe(error), id))
      );
    }
  }

  const row = await env.DB.prepare(
    `SELECT bookings.status, bookings.people, sessions.starts_at,
            sessions.cancelled_at IS NULL AND sessions.starts_at > ?2 AS open
       FROM bookings JOIN sessions ON sessions.id = bookings.session_id WHERE bookings.id = ?1`
  )
    .bind(id, now)
    .first();
  if (!row) return reply(200, { ok: true, state: "gone" }, origin);
  const state = row.status === CANCELLED ? "cancelled" : row.open ? "active" : "closed";
  return reply(200, { ok: true, state, startsAt: row.starts_at, people: row.people }, origin);
}

async function handleBooking(request, env, ctx, origin) {
  const { input, refusal } = await readInput(request, origin);
  if (refusal) return refusal;
  if (input.contact_ref) return reply(400, { ok: false, code: "rejected" }, origin);

  const now = Date.now();
  const { booking, errors, validId } = validate(input, now);
  if (booking.session !== null && !errors.session && !(await attachSession(env, booking, now))) {
    errors.session = "sessionGone";
  }
  if (Object.keys(errors).length) return reply(422, { ok: false, code: "invalid", fields: errors }, origin);
  if (!validId) return reply(400, { ok: false, code: "malformed" }, origin);

  const outcome = await save(env, booking, request.headers.get("CF-Connecting-IP") || "unknown", now);
  if (outcome === "limited") return reply(429, { ok: false, code: "limited" }, origin);
  if (outcome === "conflict") return reply(409, { ok: false, code: "conflict" }, origin);
  if (outcome === "sessionFull" || outcome === "sessionGone") {
    return reply(422, { ok: false, code: "invalid", fields: { session: outcome } }, origin);
  }
  if (outcome === "saved") {
    ctx.waitUntil(
      deliverNew(env, booking.id).catch((error) => logError(env, "deliver", describe(error), booking.id))
    );
  }
  const result = { ok: true, duplicate: outcome !== "saved" };
  if (booking.session !== null && outcome !== "duplicate") result.cancel = await cancelToken(env, booking.id);
  return reply(outcome === "saved" ? 201 : 200, result, origin);
}

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname === "/telegram") return handleTelegram(request, env);
    if (!["/booking", "/sessions", "/cancel"].includes(pathname)) return reply(404, { ok: false, code: "not_found" });

    const origin = request.headers.get("Origin");
    if (!origin || !allowedOrigins(env).includes(origin)) return reply(403, { ok: false, code: "forbidden" });
    if (pathname === "/sessions") {
      if (request.method !== "GET") return reply(405, { ok: false, code: "method" }, origin);
      try {
        return reply(200, { ok: true, sessions: await openSessions(env, Date.now()) }, origin);
      } catch (error) {
        await logError(env, "sessions", describe(error));
        return reply(500, { ok: false, code: "server" }, origin);
      }
    }
    if (request.method === "OPTIONS") return preflight(origin);
    if (request.method !== "POST") return reply(405, { ok: false, code: "method" }, origin);

    try {
      const handle = pathname === "/cancel" ? handleCancel : handleBooking;
      return await handle(request, env, ctx, origin);
    } catch (error) {
      await logError(env, pathname.slice(1), describe(error));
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
      await run("cancel_notices", () => sendCancelNotices(env, chatId));
      await run("removals", () => removeMessages(env, chatId));
      await run("reminders", () => sendReminders(env, chatId, now));
      await run("session_lists", () => sendSessionLists(env, chatId, now));
      await run("report", () => sendReport(env, chatId, now));
    }
    if (chatId && new Date(now).getUTCMinutes() % 5 === 0) await run("commands", () => ensureCommands(env, chatId));
    if (new Date(now).getUTCMinutes() % 10 === 0) {
      await run("clean_up", () => cleanUp(env, Date.now()));
    }
  }
};
