const ALLOWED_ORIGIN = 'https://curierfloresti.github.io';
const ORDERS_STATUS_KEY = 'orders';
const ADMIN_SETTINGS_KEY = 'admin-settings';
const REVIEWS_PREFIX = 'review:';
const REVIEW_ORDER_PREFIX = 'review-order:';
const SITE_VISITS_PREFIX = 'site-visit:';
const SITE_VISITS_RESET_KEY = 'site-visits-reset-epoch';
const SITE_ORDERS_PREFIX = 'site-order:';
const ADMIN_SESSIONS_PREFIX = 'admin-session:';
const ADMIN_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
const PROMO_ENTRY_DURATION_MS = 30 * 24 * 60 * 60 * 1000;
const SCRATCH_EVENT_START_DATE = '2026-12-11';
const SCRATCH_EVENT_END_DATE = '2026-12-30';
const PROMO_PHONE_LOCKED_MESSAGE = 'Acest număr de telefon are deja un cod promoțional activ. Poți folosi alt cod după expirarea perioadei de 30 de zile.';
const REVIEW_ORDER_TOKEN_PATTERN = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/iu;
const MAX_REVIEW_NAME_LENGTH = 60;
const MAX_REVIEW_COMMENT_LENGTH = 200;
const CHISINAU_DATE_FORMATTER = new Intl.DateTimeFormat('en', {
  timeZone: 'Europe/Chisinau',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const ALLOWED_STORES = ['Bravo', 'Amore Sushi', 'Panda', 'Farmacie', 'Magazin de flori', 'Șampanie și băuturi alcoolice', 'Samurai Sushi', 'Davidan', 'Casa perfectă și curată'];
const DELIVERY_FEES = {
  'Florești':50,'Spital':55,'Vărvăreuca':55,'Bobulești':75,'Alexeevca':85,'Gura Camencii':85,'Pensiunea La Iepuraș':85,'Pensiunea La Epuraș':85,'Pensiunea Iepuraș':85,'Mărculești':95,'Lunga':105,'Gura Căinarului':115,'Gvozdova':90,'Cenușa':125,'Roșietici':125,'Ghindești':135,'Prajila':135,'Răduleni Vechi':135,'Rogojeni':135,'Sevirova':145,'Cașunca':165,'Vadeni':155,'Putinești':175,'Ciripcău':185,'Trifănești':185,'Ciutulești':195,'Nicolaevca':205,'Izvoare':225,'Domulgeni':245,'Temeleuți':325,'Ștefănești':345,
};
const DEFAULT_STORE_SETTINGS = {
  'Bravo': { enabled: true, opening: '09:00', closing: '20:00' },
  'Amore Sushi': { enabled: true, opening: '11:00', closing: '22:00' },
  'Panda': { enabled: true, opening: '09:00', closing: '22:00' },
  'Farmacie': { enabled: true, opening: '09:00', closing: '19:30' },
  'Magazin de flori': { enabled: true, opening: '09:00', closing: '20:00' },
  'Șampanie și băuturi alcoolice': { enabled: true, opening: '09:00', closing: '22:00' },
  'Samurai Sushi': { enabled: true, opening: '', closing: '' },
  'Davidan': { enabled: true, opening: '09:00', closing: '17:00' },
  'Casa perfectă și curată': { enabled: true, opening: '09:00', closing: '19:00' },
};
const PROMO_DISCOUNTS = [0, 5, 10, 20, 30, 40, 50];
const PROMO_REWARDS = [0, 5, 10, 20, 30, 40, 50];

function validateAdminSettings(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || !value.deliveryFees || typeof value.deliveryFees !== 'object' || Array.isArray(value.deliveryFees)
    || !value.stores || typeof value.stores !== 'object' || Array.isArray(value.stores)
    || typeof value.announcement !== 'string' || value.announcement.length > 280
    || !Array.isArray(value.promos) || value.promos.length > 50
    || Object.keys(value.stores).length !== ALLOWED_STORES.length
    || Object.keys(value.stores).some(store => !ALLOWED_STORES.includes(store))
    || Object.keys(value.deliveryFees).length < 1 || Object.keys(value.deliveryFees).length > 100) {
    throw new Error('Configurările de administrare nu sunt valide.');
  }
  const deliveryFees = {};
  for (const [locality, fee] of Object.entries(value.deliveryFees)) {
    if (!locality.trim() || locality.length > 80 || Object.hasOwn(deliveryFees, locality.trim())
      || !Number.isInteger(fee) || fee < 0 || fee > 2000) {
      throw new Error('Verifică localitățile și tarifele de livrare.');
    }
    deliveryFees[locality.trim()] = fee;
  }
  const stores = {};
  for (const store of ALLOWED_STORES) {
    const setting = value.stores[store];
    if (!setting || typeof setting.enabled !== 'boolean'
      || typeof setting.opening !== 'string' || typeof setting.closing !== 'string'
      || !((setting.opening === '' && setting.closing === '')
        || (/^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(setting.opening)
          && /^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(setting.closing)
          && setting.opening < setting.closing))) {
      throw new Error(`Verifică programul magazinului ${store}.`);
    }
    stores[store] = { enabled: setting.enabled, opening: setting.opening, closing: setting.closing };
  }
  const promoCodes = new Set();
  const promos = value.promos.map(promo => {
    if (!promo || typeof promo !== 'object' || typeof promo.code !== 'string'
      || !/^[A-Z0-9_-]{3,32}$/u.test(promo.code.trim().toUpperCase())
      || typeof promo.enabled !== 'boolean'
      || !PROMO_DISCOUNTS.includes(promo.discount)
      || !PROMO_REWARDS.includes(promo.reward)
      || (promo.reward > 0 && promo.rewardOrder !== undefined
        && (!Number.isInteger(promo.rewardOrder) || promo.rewardOrder < 2 || promo.rewardOrder > 10))
      || (promo.discount === 0 && promo.reward === 0)) {
      throw new Error('Verifică codurile promoționale și reducerile alese.');
    }
    const code = promo.code.trim().toUpperCase();
    if (promoCodes.has(code)) throw new Error('Codurile promoționale trebuie să fie unice.');
    promoCodes.add(code);
    return {
      code,
      enabled: promo.enabled,
      discount: promo.discount,
      reward: promo.reward,
      rewardOrder: promo.reward > 0 ? promo.rewardOrder ?? 5 : 5,
    };
  });
  return { announcement: value.announcement.trim(), deliveryFees, stores, promos };
}

async function getAdminSettings(env) {
  const saved = await env.ORDERS_STATUS.get(ADMIN_SETTINGS_KEY, { type: 'json' });
  if (saved === null) {
    return validateAdminSettings({
      announcement: '',
      deliveryFees: DELIVERY_FEES,
      stores: DEFAULT_STORE_SETTINGS,
      promos: [],
    });
  }
  return validateAdminSettings(Object.hasOwn(saved, 'promos') ? saved : { ...saved, promos: [] });
}

function isPromoPhoneError(error) {
  return error instanceof Error
    && error.message === 'Introdu un număr de telefon valid pentru codul promoțional.';
}

async function getPromoCustomerHash(phone, env) {
  const digits = phone.replace(/\D/gu, '');
  if (digits.length < 7 || digits.length > 15) throw new Error('Introdu un număr de telefon valid pentru codul promoțional.');
  const keyMaterial = env.PROMO_TRACKING_SECRET || env.TELEGRAM_BOT_TOKEN || env.ORDERS_ADMIN_PASSWORD;
  if (typeof keyMaterial !== 'string' || !keyMaterial) throw new Error('Serviciul de promoții nu este configurat.');
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(keyMaterial),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(digits)));
  return Array.from(signature, byte => byte.toString(16).padStart(2, '0')).join('');
}

async function getPromoProgress(env, promo, entry) {
  const progress = await env.PROMO_DB.prepare(`
    SELECT COUNT(*) AS completed_orders,
      MAX(CASE WHEN loyalty_bonus > 0 THEN 1 ELSE 0 END) AS reward_used
    FROM orders
    WHERE promo_entry_id = ? AND status IN ('accepted', 'pending')
  `).bind(entry.id).first();
  const completedOrders = progress.completed_orders;
  const rewardUsed = progress.reward_used === 1;
  const nextOrder = completedOrders + 1;
  const loyaltyBonus = !rewardUsed && promo.reward > 0 && nextOrder === promo.rewardOrder ? promo.reward : 0;
  const discountUsed = promo.discount > 0 && completedOrders > 0;
  return {
    code: promo.code,
    discount: promo.discount,
    reward: promo.reward,
    rewardOrder: promo.rewardOrder,
    loyaltyBonus,
    discountUsed,
    completedOrders,
    ordersUntilReward: Math.max(0, promo.rewardOrder - completedOrders),
    customerHash: entry.customerHash,
    entryId: entry.id,
    rewardUsed,
    expiresAt: entry.expiresAt,
  };
}

async function updateOrderRecordStatus(env, id, status, acceptedAt = null) {
  try {
    const result = await env.PROMO_DB.prepare(`
      UPDATE orders
      SET status = ?, accepted_at = ?
      WHERE id = ?
    `).bind(status, acceptedAt, id).run();
    if (result.meta?.changes !== 1) {
      console.error(`Comanda ${id} nu a fost actualizată în D1.`);
      return false;
    }
    return true;
  } catch (error) {
    console.error(`Comanda ${id} a fost trimisă, dar starea ei nu s-a putut salva în D1:`, error);
    return false;
  }
}

async function getPromoEntry(env, promo, phone, create = false) {
  if (!env.PROMO_DB) throw new Error('Baza de date promoționale D1 nu este configurată.');
  const customerHash = await getPromoCustomerHash(phone, env);
  const now = Date.now();
  await env.PROMO_DB.prepare('DELETE FROM promo_entries WHERE expires_at <= ?').bind(now).run();
  if (create) {
    const activeEntry = await env.PROMO_DB.prepare(`
      SELECT id, phone, phone_hash, code, promo_type, discount, reward, reward_order, entered_at, expires_at, first_order_at
      FROM promo_entries
      WHERE phone_hash = ? AND expires_at > ?
    `).bind(customerHash, now).first();
    if (activeEntry && activeEntry.code !== promo.code) {
      const error = new Error(PROMO_PHONE_LOCKED_MESSAGE);
      error.code = 'PROMO_PHONE_LOCKED';
      throw error;
    }
    if (activeEntry) return promoEntryFromRow(activeEntry);
    await env.PROMO_DB.prepare(`
      INSERT INTO promo_entries (
        id, phone_hash, phone, code, promo_type, discount, reward, reward_order, entered_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(phone_hash) DO NOTHING
    `).bind(
      crypto.randomUUID(),
      customerHash,
      phone.trim(),
      promo.code,
      promo.discount > 0 && promo.reward > 0 ? 'combined' : promo.reward > 0 ? 'order_reward' : 'instant',
      promo.discount,
      promo.reward,
      promo.rewardOrder,
      now,
      now + PROMO_ENTRY_DURATION_MS,
    ).run();
  }
  const row = await env.PROMO_DB.prepare(`
    SELECT id, phone, phone_hash, code, promo_type, discount, reward, reward_order, entered_at, expires_at, first_order_at
    FROM promo_entries
    WHERE phone_hash = ? AND expires_at > ?
  `).bind(customerHash, now).first();
  if (!row) return null;
  if (promo && row.code !== promo.code) {
    const error = new Error(PROMO_PHONE_LOCKED_MESSAGE);
    error.code = 'PROMO_PHONE_LOCKED';
    throw error;
  }
  return promoEntryFromRow(row);
}

function promoEntryFromRow(row) {
  return {
    id: row.id,
    phone: row.phone,
    customerHash: row.phone_hash,
    code: row.code,
    promoType: row.promo_type,
    discount: row.discount,
    reward: row.reward,
    rewardOrder: row.reward_order,
    enteredAt: row.entered_at,
    expiresAt: row.expires_at,
    firstOrderAt: row.first_order_at,
  };
}

function promoSettingsFromEntry(entry) {
  return {
    code: entry.code,
    enabled: true,
    discount: entry.discount,
    reward: entry.reward,
    rewardOrder: entry.rewardOrder,
  };
}

function minuteOfChisinauDay(date) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Chisinau',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return Number(values.hour) * 60 + Number(values.minute);
}

function isStoreAvailable(settings, store, date = new Date()) {
  const setting = settings.stores[store];
  if (!setting?.enabled) return false;
  if (!setting.opening) return true;
  const [openingHour, openingMinute] = setting.opening.split(':').map(Number);
  const [closingHour, closingMinute] = setting.closing.split(':').map(Number);
  const minute = minuteOfChisinauDay(date);
  return minute >= openingHour * 60 + openingMinute && minute < closingHour * 60 + closingMinute;
}

async function listPrefixedKeys(env, prefix, visit) {
  let cursor;
  do {
    const result = await env.ORDERS_STATUS.list({ prefix, limit: 1000, ...(cursor ? { cursor } : {}) });
    for (const key of result.keys) visit(key);
    cursor = result.list_complete ? undefined : result.cursor;
    if (!result.list_complete && !cursor) throw new Error('Lista statisticilor este incompletă.');
  } while (cursor);
}
function parseAmount(value) {
  const amount = Number(value.replace(/[\s\u00a0\u202f]/g, '').replace(',', '.'));
  return Number.isFinite(amount) ? Math.round(amount * 100) : null;
}

function getProductSubtotal(entry) {
  const summary = entry.items.match(/^Total (produse|parțial):\s*([\d\s\u00a0\u202f]+(?:[,.]\d{1,2})?)\s*MDL/mu);
  if (summary) {
    const cents = parseAmount(summary[2]);
    return { cents: cents ?? 0, complete: cents !== null && summary[1].toLocaleLowerCase('ro') === 'produse' };
  }

  const lines = entry.items.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  let cents = 0;
  let complete = lines.length > 0;
  for (const line of lines) {
    const match = line.match(/([\d][\d\s\u00a0\u202f]*(?:[,.]\d{1,2})?)\s*(?:MDL|lei)\s*$/i);
    if (!match) {
      complete = false;
      continue;
    }
    const lineCents = parseAmount(match[1]);
    if (lineCents === null) {
      complete = false;
      continue;
    }
    cents += lineCents;
  }

  return { cents, complete };
}

function formatAmount(cents) {
  return new Intl.NumberFormat('ro-MD', { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(cents / 100);
}

function parseStorePhoneNumbers(value) {
  if (!value) return {};

  let numbers;
  try {
    numbers = JSON.parse(value);
  } catch {
    throw new Error('Configurarea numerelor magazinelor nu este validă.');
  }
  if (!numbers || typeof numbers !== 'object' || Array.isArray(numbers)) {
    throw new Error('Configurarea numerelor magazinelor nu este validă.');
  }

  for (const [store, contacts] of Object.entries(numbers)) {
    if (!ALLOWED_STORES.includes(store) || !Array.isArray(contacts) || contacts.length > 5
      || contacts.some(contact => !contact || typeof contact.number !== 'string'
        || !/^[+\d\s().-]{5,40}$/u.test(contact.number)
        || (contact.label !== undefined && (typeof contact.label !== 'string' || contact.label.length > 60)))) {
      throw new Error('Configurarea numerelor magazinelor nu este validă.');
    }
  }
  return numbers;
}

function json(body, status = 200, origin = '') {
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
  if (origin === ALLOWED_ORIGIN) {
    headers['Access-Control-Allow-Origin'] = ALLOWED_ORIGIN;
    headers.Vary = 'Origin';
  }
  return new Response(JSON.stringify(body), { status, headers });
}

async function getOrdersStatus(env) {
  const status = await env.ORDERS_STATUS.get(ORDERS_STATUS_KEY, { type: 'json' });
  if (status === null) return { closed: false, message: 'Comenzile sunt deschise.' };
  if (!status || typeof status.closed !== 'boolean'
    || typeof status.message !== 'string' || status.message.length > 200) {
    throw new Error('Starea comenzilor nu este validă.');
  }
  return status;
}

async function matchesAdminPassword(supplied, expectedPassword) {
  const encoder = new TextEncoder();
  const [expectedHash, suppliedHash] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(expectedPassword)),
    crypto.subtle.digest('SHA-256', encoder.encode(supplied)),
  ]);
  const expected = new Uint8Array(expectedHash);
  const actual = new Uint8Array(suppliedHash);
  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) difference |= expected[index] ^ actual[index];
  return difference === 0;
}

async function hasAdminPassword(request, env) {
  if (typeof env.ORDERS_ADMIN_PASSWORD !== 'string' || !env.ORDERS_ADMIN_PASSWORD) return false;
  const authorization = request.headers.get('Authorization') || '';
  if (!authorization.startsWith('Bearer ')) return false;
  const supplied = authorization.slice(7);
  if (!supplied || supplied.length > 256) return false;
  if (await matchesAdminPassword(supplied, env.ORDERS_ADMIN_PASSWORD)) return true;
  if (!env.ORDERS_STATUS) return false;
  const sessionKey = await getAdminSessionKey(supplied);
  return await env.ORDERS_STATUS.get(sessionKey) === '1';
}

async function getAdminSessionKey(token) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));
  return `${ADMIN_SESSIONS_PREFIX}${Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('')}`;
}

function createAdminSessionToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function listReviews(env, status) {
  const result = await env.ORDERS_STATUS.list({ prefix: REVIEWS_PREFIX, limit: 1000 });
  return result.keys
    .map(key => ({ ...key.metadata, id: key.name.slice(REVIEWS_PREFIX.length) }))
    .filter(review => review && review.status === status)
    .sort((first, second) => second.createdAt.localeCompare(first.createdAt))
    .slice(0, 100);
}

function getChisinauDate(date) {
  const parts = CHISINAU_DATE_FORMATTER.formatToParts(date);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function isScratchEventActive(date) {
  return date >= SCRATCH_EVENT_START_DATE && date <= SCRATCH_EVENT_END_DATE;
}

export function doesScratchWin(value) {
  return value < 0x80000000;
}

async function getScratchBrowserHash(browserId, env) {
  const keyMaterial = env.PROMO_TRACKING_SECRET || env.ORDERS_ADMIN_PASSWORD;
  if (typeof keyMaterial !== 'string' || !keyMaterial) {
    throw new Error('Serviciul de promoții nu este configurat.');
  }
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(keyMaterial),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = new Uint8Array(await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(browserId),
  ));
  return Array.from(signature, byte => byte.toString(16).padStart(2, '0')).join('');
}

function getSiteVisitPeriods(now) {
  const today = getChisinauDate(now);
  const [year, month, day] = today.split('-').map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const weekStart = new Date(Date.UTC(year, month - 1, day - ((weekday + 6) % 7)))
    .toISOString().slice(0, 10);
  return { today, weekStart, month: today.slice(0, 7), year: String(year) };
}

async function getSiteStatistics(env) {
  const periods = getSiteVisitPeriods(new Date());
  const visitEpoch = await env.ORDERS_STATUS.get(SITE_VISITS_RESET_KEY);
  const statistics = {
    day: 0, week: 0, month: 0, year: 0,
    ordersDay: 0, ordersWeek: 0, ordersMonth: 0, ordersYear: 0,
    salesDayCents: 0, salesWeekCents: 0, salesMonthCents: 0, salesYearCents: 0,
    approvedReviews: 0, averageRating: null,
  };
  const years = [periods.year];
  if (periods.weekStart.slice(0, 4) !== periods.year) years.push(periods.weekStart.slice(0, 4));
  for (const year of years) {
    await listPrefixedKeys(env, `${SITE_VISITS_PREFIX}${year}-`, ({ name, metadata }) => {
      if (visitEpoch !== null && metadata?.epoch !== visitEpoch) return;
      const localDate = name.slice(SITE_VISITS_PREFIX.length, SITE_VISITS_PREFIX.length + 10);
      if (!/^\d{4}-\d{2}-\d{2}$/u.test(localDate)) return;
      if (localDate === periods.today) statistics.day += 1;
      if (localDate >= periods.weekStart && localDate <= periods.today) statistics.week += 1;
      if (localDate.startsWith(periods.month)) statistics.month += 1;
      if (localDate.startsWith(periods.year)) statistics.year += 1;
    });
    await listPrefixedKeys(env, `${SITE_ORDERS_PREFIX}${year}-`, ({ name, metadata }) => {
      const localDate = name.slice(SITE_ORDERS_PREFIX.length, SITE_ORDERS_PREFIX.length + 10);
      if (!/^\d{4}-\d{2}-\d{2}$/u.test(localDate)) return;
      const isDay = localDate === periods.today;
      const isWeek = localDate >= periods.weekStart && localDate <= periods.today;
      const isMonth = localDate.startsWith(periods.month);
      const isYear = localDate.startsWith(periods.year);
      if (isDay) statistics.ordersDay += 1;
      if (isWeek) statistics.ordersWeek += 1;
      if (isMonth) statistics.ordersMonth += 1;
      if (isYear) statistics.ordersYear += 1;
      if (Number.isSafeInteger(metadata?.totalCents) && metadata.totalCents >= 0) {
        if (isDay) statistics.salesDayCents += metadata.totalCents;
        if (isWeek) statistics.salesWeekCents += metadata.totalCents;
        if (isMonth) statistics.salesMonthCents += metadata.totalCents;
        if (isYear) statistics.salesYearCents += metadata.totalCents;
      }
    });
  }
  let ratingTotal = 0;
  await listPrefixedKeys(env, REVIEWS_PREFIX, ({ metadata }) => {
    if (metadata?.status !== 'approved') return;
    statistics.approvedReviews += 1;
    if (Number.isInteger(metadata.rating) && metadata.rating >= 1 && metadata.rating <= 5) {
      ratingTotal += metadata.rating;
    }
  });
  if (statistics.approvedReviews) {
    statistics.averageRating = Math.round(ratingTotal / statistics.approvedReviews * 100) / 100;
  }
  return statistics;
}

function reviewMetadata(review) {
  const { name, rating, speedRating, comment, createdAt, status } = review;
  return { name, rating, speedRating, comment, createdAt, status };
}

async function getReviewOrderKey(token) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));
  const encoded = Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
  return `${REVIEW_ORDER_PREFIX}${encoded}`;
}

async function discardReviewOrderToken(env, key) {
  try {
    await env.ORDERS_STATUS.delete(key);
  } catch (error) {
    console.error('Nu am putut șterge tokenul de recenzie pentru o comandă eșuată:', error);
  }
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    if (origin !== ALLOWED_ORIGIN) return json({ ok: false, error: 'Origine nepermisă.' }, 403);
    const pathname = new URL(request.url).pathname.replace(/\/+$/u, '') || '/';
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Authorization, Content-Type',
          'Access-Control-Max-Age': '86400',
          Vary: 'Origin',
        },
      });
    }
    if (pathname === '/scratch/status' && request.method === 'GET') {
      try {
        const today = getChisinauDate(new Date());
        if (!isScratchEventActive(today)) return json({ ok: true, active: false }, 200, origin);
        if (!env.PROMO_DB) return json({ ok: false, error: 'Serviciul de promoții nu este disponibil.' }, 503, origin);
        await env.PROMO_DB.prepare('SELECT 1 FROM scratch_attempts LIMIT 1').bind().first();
        const settings = await getAdminSettings(env);
        const active = settings.promos.some(promo => promo.enabled && promo.discount > 0);
        return json({ ok: true, active }, 200, origin);
      } catch {
        return json({ ok: false, error: 'Nu am putut verifica jocul promoțional.' }, 503, origin);
      }
    }
    if (pathname === '/scratch/draw' && request.method === 'POST') {
      if (!env.PROMO_DB) return json({ ok: false, error: 'Serviciul de promoții nu este disponibil.' }, 503, origin);
      let input;
      try {
        input = await request.json();
      } catch {
        return json({ ok: false, error: 'Datele jocului nu sunt valide.' }, 400, origin);
      }
      const browserId = typeof input?.browserId === 'string' ? input.browserId : '';
      if (!REVIEW_ORDER_TOKEN_PATTERN.test(browserId)) {
        return json({ ok: false, error: 'Datele jocului nu sunt valide.' }, 400, origin);
      }
      const drawDate = getChisinauDate(new Date());
      if (!isScratchEventActive(drawDate)) {
        return json({ ok: false, error: 'Evenimentul promoțional nu este activ.' }, 410, origin);
      }
      try {
        const settings = await getAdminSettings(env);
        const eligiblePromos = settings.promos.filter(promo => promo.enabled && promo.discount > 0);
        if (!eligiblePromos.length) {
          return json({ ok: false, error: 'Nu există coduri active pentru joc.' }, 503, origin);
        }
        const browserHash = await getScratchBrowserHash(browserId, env);
        const roll = crypto.getRandomValues(new Uint32Array(2));
        const won = doesScratchWin(roll[0]);
        const promo = won ? eligiblePromos[Math.floor(roll[1] / 0x100000000 * eligiblePromos.length)] : null;
        await env.PROMO_DB.prepare(`
          INSERT OR IGNORE INTO scratch_attempts (browser_hash, draw_date, won, promo_code, created_at)
          VALUES (?, ?, ?, ?, ?)
        `).bind(browserHash, drawDate, won ? 1 : 0, promo?.code ?? null, Date.now()).run();
        const attempt = await env.PROMO_DB.prepare(`
          SELECT won, promo_code
          FROM scratch_attempts
          WHERE browser_hash = ? AND draw_date = ?
        `).bind(browserHash, drawDate).first();
        if (!attempt) throw new Error('Încercarea promoțională nu a putut fi salvată.');
        const prize = attempt.won === 1
          ? settings.promos.find(item => item.code === attempt.promo_code)
          : null;
        if (attempt.won === 1 && !prize) throw new Error('Codul câștigător nu mai este configurat.');
        return json({
          ok: true,
          won: attempt.won === 1,
          ...(prize ? { code: prize.code, discount: prize.discount } : {}),
        }, 200, origin);
      } catch (error) {
        console.error('Nu s-a putut procesa încercarea promoțională:', error);
        return json({ ok: false, error: 'Nu s-a putut porni jocul. Încearcă din nou.' }, 503, origin);
      }
    }
    if (pathname === '/status' && request.method === 'GET') {
      try {
        return json(await getOrdersStatus(env), 200, origin);
      } catch {
        return json({ ok: false, error: 'Nu am putut verifica starea comenzilor.' }, 503, origin);
      }
    }
    if (pathname === '/config' && request.method === 'GET') {
      if (!env.ORDERS_STATUS) return json({ ok: false, error: 'Stocarea configurărilor nu este disponibilă.' }, 503, origin);
      try {
        const { announcement, deliveryFees, stores } = await getAdminSettings(env);
        return json({ announcement, deliveryFees, stores }, 200, origin);
      } catch {
        return json({ ok: false, error: 'Nu am putut încărca setările site-ului.' }, 503, origin);
      }
    }
    if (pathname === '/promo/status' && request.method === 'POST') {
      if (!env.PROMO_DB) return json({ ok: false, error: 'Serviciul de promoții nu este disponibil.' }, 503, origin);
      let input;
      try {
        input = await request.json();
      } catch {
        return json({ ok: false, error: 'Datele numărului de telefon nu sunt valide.' }, 400, origin);
      }
      const phone = typeof input?.phone === 'string' ? input.phone : '';
      try {
        const entry = await getPromoEntry(env, null, phone);
        if (!entry) return json({ ok: true, active: false }, 200, origin);
        const promo = promoSettingsFromEntry(entry);
        const progress = await getPromoProgress(env, promo, entry);
        return json({
          ok: true,
          active: true,
          code: promo.code,
          discount: promo.discount,
          reward: promo.reward,
          rewardOrder: promo.reward ? promo.rewardOrder : null,
          completedOrders: progress.completedOrders,
          ordersUntilReward: progress.ordersUntilReward,
          used: progress.rewardUsed || progress.discountUsed,
          expiresAt: entry.expiresAt,
        }, 200, origin);
      } catch (error) {
        const invalidPhone = isPromoPhoneError(error);
        return json({
          ok: false,
          error: invalidPhone ? error.message : 'Serviciul de promoții nu este disponibil.',
        }, invalidPhone ? 400 : 503, origin);
      }
    }
    if (pathname === '/promo/validate' && request.method === 'POST') {
      if (!env.ORDERS_STATUS || !env.PROMO_DB) return json({ ok: false, error: 'Serviciul de promoții nu este disponibil.' }, 503, origin);
      let input;
      try {
        input = await request.json();
      } catch {
        return json({ ok: false, error: 'Datele codului promoțional nu sunt valide.' }, 400, origin);
      }
      const code = typeof input?.code === 'string' ? input.code.trim().toUpperCase() : '';
      const phone = typeof input?.phone === 'string' ? input.phone : '';
      if (!/^[A-Z0-9_-]{3,32}$/u.test(code)) {
        return json({ ok: false, error: 'Introdu un cod promoțional valid.' }, 400, origin);
      }
      try {
        const settings = await getAdminSettings(env);
        let entry = await getPromoEntry(env, null, phone);
        if (entry && entry.code !== code) {
          return json({ ok: false, error: PROMO_PHONE_LOCKED_MESSAGE }, 409, origin);
        }
        let promo = entry ? promoSettingsFromEntry(entry) : settings.promos.find(item => item.code === code && item.enabled);
        if (!promo) return json({ ok: false, error: 'Codul promoțional nu există sau nu mai este activ.' }, 404, origin);
        if (!entry) {
          entry = await getPromoEntry(env, promo, phone, true);
          if (!entry) throw new Error('Codul promoțional nu a putut fi activat.');
        }
        const progress = await getPromoProgress(env, promo, entry);
        return json({
          ok: true,
          code: promo.code,
          discount: promo.discount,
          reward: promo.reward,
          rewardOrder: promo.reward ? promo.rewardOrder : null,
          completedOrders: progress.completedOrders,
          ordersUntilReward: progress.ordersUntilReward,
          used: progress.rewardUsed || progress.discountUsed,
          expiresAt: progress.expiresAt,
        }, 200, origin);
      } catch (error) {
        const invalidPhone = isPromoPhoneError(error);
        return json({
          ok: false,
          error: invalidPhone || error.code === 'PROMO_PHONE_LOCKED' ? error.message : 'Serviciul de promoții nu este disponibil.',
        }, invalidPhone ? 400 : error.code === 'PROMO_PHONE_LOCKED' ? 409 : 503, origin);
      }
    }
    if (pathname === '/visit' && request.method === 'POST') {
      if (!env.ORDERS_STATUS) return json({ ok: false, error: 'Stocarea statisticilor nu este configurată.' }, 503, origin);
      try {
        const visitDate = getChisinauDate(new Date());
        const visitEpoch = await env.ORDERS_STATUS.get(SITE_VISITS_RESET_KEY) || 'initial';
        await env.ORDERS_STATUS.put(`${SITE_VISITS_PREFIX}${visitDate}:${crypto.randomUUID()}`, '1', {
          expirationTtl: 400 * 24 * 60 * 60,
          metadata: { epoch: visitEpoch },
        });
        return json({ ok: true }, 200, origin);
      } catch {
        return json({ ok: false, error: 'Nu am putut înregistra accesarea.' }, 503, origin);
      }
    }
    if (pathname === '/reviews' && request.method === 'GET') {
      if (!env.ORDERS_STATUS) return json({ ok: false, error: 'Stocarea recenziilor nu este configurată.' }, 503, origin);
      try {
        return json({ reviews: await listReviews(env, 'approved') }, 200, origin);
      } catch {
        return json({ ok: false, error: 'Nu am putut încărca recenziile.' }, 503, origin);
      }
    }
    if (pathname === '/reviews' && request.method === 'POST') {
      if (!env.ORDERS_STATUS) return json({ ok: false, error: 'Stocarea recenziilor nu este configurată.' }, 503, origin);
      let review;
      try {
        review = await request.json();
      } catch {
        return json({ ok: false, error: 'Datele recenziei nu sunt valide.' }, 400, origin);
      }
      if (!review || typeof review !== 'object' || Array.isArray(review)) {
        return json({ ok: false, error: 'Datele recenziei nu sunt valide.' }, 400, origin);
      }
      if (typeof review.website === 'string' && review.website.trim()) return json({ ok: true, pending: true }, 200, origin);
      const orderToken = typeof review.orderToken === 'string' && REVIEW_ORDER_TOKEN_PATTERN.test(review.orderToken)
        ? review.orderToken.toLowerCase()
        : '';
      if (!orderToken) return json({ ok: false, error: 'Poți trimite o recenzie doar după ce ai făcut o comandă.' }, 403, origin);
      const name = typeof review.name === 'string' ? review.name.trim() : '';
      const comment = typeof review.comment === 'string' ? review.comment.trim() : '';
      if (name.length > MAX_REVIEW_NAME_LENGTH || comment.length < 3 || comment.length > MAX_REVIEW_COMMENT_LENGTH
        || !Number.isInteger(review.rating) || review.rating < 1 || review.rating > 5
        || !Number.isInteger(review.speedRating) || review.speedRating < 1 || review.speedRating > 5) {
        return json({ ok: false, error: 'Completează recenzia și acordă ambele evaluări între 1 și 5 stele.' }, 400, origin);
      }
      const reverseTimestamp = String(9_999_999_999_999 - Date.now()).padStart(13, '0');
      const record = {
        id: `${reverseTimestamp}-${crypto.randomUUID()}`,
        name,
        rating: review.rating,
        speedRating: review.speedRating,
        comment,
        createdAt: new Date().toISOString(),
        status: 'pending',
      };
      const metadata = reviewMetadata(record);
      if (new TextEncoder().encode(JSON.stringify(metadata)).byteLength > 1024) {
        return json({ ok: false, error: 'Numele sau comentariul recenziei este prea lung.' }, 400, origin);
      }
      let orderKey;
      let orderRecord;
      try {
        orderKey = await getReviewOrderKey(orderToken);
        orderRecord = await env.ORDERS_STATUS.get(orderKey, { type: 'json' });
        if (!orderRecord) return json({ ok: false, error: 'Comanda nu a fost găsită. Trimite o comandă înainte de recenzie.' }, 403, origin);
        if (orderRecord.status !== 'available') return json({ ok: false, error: 'Pentru această comandă a fost deja trimisă o recenzie.' }, 409, origin);
        orderRecord.status = 'used';
        orderRecord.reviewId = record.id;
        await env.ORDERS_STATUS.put(orderKey, JSON.stringify(orderRecord));
        record.orderId = orderRecord.orderId;
        await env.ORDERS_STATUS.put(`${REVIEWS_PREFIX}${record.id}`, JSON.stringify(record), {
          metadata,
        });
        return json({ ok: true, pending: true }, 201, origin);
      } catch {
        if (orderKey && orderRecord?.status === 'used') {
          try {
            orderRecord.status = 'available';
            delete orderRecord.reviewId;
            await env.ORDERS_STATUS.put(orderKey, JSON.stringify(orderRecord));
          } catch (error) {
            console.error('Nu am putut elibera tokenul de recenzie după eroarea de salvare:', error);
          }
        }
        return json({ ok: false, error: 'Nu am putut salva recenzia. Încearcă din nou.' }, 503, origin);
      }
    }
    if (pathname === '/admin/auth' && request.method === 'POST') {
      if (!env.ORDERS_STATUS || typeof env.ORDERS_ADMIN_PASSWORD !== 'string'
        || env.ORDERS_ADMIN_PASSWORD.length < 14) {
        return json({ ok: false, error: 'Administrarea comenzilor nu este configurată.' }, 503, origin);
      }
      const authorization = request.headers.get('Authorization') || '';
      const supplied = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
      if (!await hasAdminPassword(request, env)) return json({ ok: false, error: 'Parola nu este corectă.' }, 401, origin);
      const sessionToken = await matchesAdminPassword(supplied, env.ORDERS_ADMIN_PASSWORD)
        ? createAdminSessionToken()
        : supplied;
      try {
        await env.ORDERS_STATUS.put(await getAdminSessionKey(sessionToken), '1', {
          expirationTtl: ADMIN_SESSION_TTL_SECONDS,
        });
        return json({ ok: true, sessionToken }, 200, origin);
      } catch (error) {
        console.error('Nu s-a putut salva sesiunea de administrare:', error);
        return json({ ok: false, error: 'Nu s-a putut salva sesiunea de administrare.' }, 503, origin);
      }
    }
    if (pathname === '/admin/logout' && request.method === 'POST') {
      if (!env.ORDERS_STATUS || typeof env.ORDERS_ADMIN_PASSWORD !== 'string'
        || env.ORDERS_ADMIN_PASSWORD.length < 14) {
        return json({ ok: false, error: 'Administrarea comenzilor nu este configurată.' }, 503, origin);
      }
      if (!await hasAdminPassword(request, env)) return json({ ok: false, error: 'Sesiunea nu mai este validă.' }, 401, origin);
      const authorization = request.headers.get('Authorization') || '';
      try {
        await env.ORDERS_STATUS.delete(await getAdminSessionKey(authorization.slice(7)));
        return json({ ok: true }, 200, origin);
      } catch (error) {
        console.error('Nu s-a putut revoca sesiunea de administrare:', error);
        return json({ ok: false, error: 'Nu s-a putut încheia sesiunea de administrare.' }, 503, origin);
      }
    }
    if (pathname === '/admin/reviews' && request.method === 'GET') {
      if (!env.ORDERS_STATUS) return json({ ok: false, error: 'Stocarea recenziilor nu este configurată.' }, 503, origin);
      if (typeof env.ORDERS_ADMIN_PASSWORD !== 'string' || env.ORDERS_ADMIN_PASSWORD.length < 14) {
        return json({ ok: false, error: 'Administrarea comenzilor nu este configurată.' }, 503, origin);
      }
      if (!await hasAdminPassword(request, env)) return json({ ok: false, error: 'Parola nu este corectă.' }, 401, origin);
      try {
        return json({ reviews: await listReviews(env, 'pending') }, 200, origin);
      } catch {
        return json({ ok: false, error: 'Nu am putut încărca recenziile în așteptare.' }, 503, origin);
      }
    }
    if (pathname === '/admin/promo-entries' && request.method === 'GET') {
      if (!env.PROMO_DB) return json({ ok: false, error: 'Baza de date promoțională D1 nu este configurată.' }, 503, origin);
      if (typeof env.ORDERS_ADMIN_PASSWORD !== 'string' || env.ORDERS_ADMIN_PASSWORD.length < 14) {
        return json({ ok: false, error: 'Administrarea comenzilor nu este configurată.' }, 503, origin);
      }
      if (!await hasAdminPassword(request, env)) return json({ ok: false, error: 'Parola nu este corectă.' }, 401, origin);
      try {
        const now = Date.now();
        await env.PROMO_DB.prepare('DELETE FROM promo_entries WHERE expires_at <= ?').bind(now).run();
        const { results } = await env.PROMO_DB.prepare(`
          SELECT phone, code, promo_type, discount, reward, reward_order, entered_at, expires_at, first_order_at
          FROM promo_entries
          WHERE expires_at > ?
          ORDER BY expires_at ASC
        `).bind(now).all();
        return json({
          entries: results.map(entry => ({
            phone: entry.phone,
            code: entry.code,
            type: entry.promo_type,
            discount: entry.discount,
            reward: entry.reward,
            rewardOrder: entry.reward_order,
            enteredAt: entry.entered_at,
            expiresAt: entry.expires_at,
            daysRemaining: Math.max(1, Math.ceil((entry.expires_at - now) / (24 * 60 * 60 * 1000))),
          })),
        }, 200, origin);
      } catch {
        return json({ ok: false, error: 'Nu am putut încărca persoanele care au introdus coduri promoționale.' }, 503, origin);
      }
    }
    if (pathname === '/admin/statistics' && request.method === 'GET') {
      if (!env.ORDERS_STATUS) return json({ ok: false, error: 'Stocarea statisticilor nu este configurată.' }, 503, origin);
      if (typeof env.ORDERS_ADMIN_PASSWORD !== 'string' || env.ORDERS_ADMIN_PASSWORD.length < 14) {
        return json({ ok: false, error: 'Administrarea comenzilor nu este configurată.' }, 503, origin);
      }
      if (!await hasAdminPassword(request, env)) return json({ ok: false, error: 'Parola nu este corectă.' }, 401, origin);
      try {
        return json(await getSiteStatistics(env), 200, origin);
      } catch {
        return json({ ok: false, error: 'Nu am putut încărca statisticile.' }, 503, origin);
      }
    }
    if (pathname === '/admin/statistics/reset-visits' && request.method === 'POST') {
      if (!env.ORDERS_STATUS) return json({ ok: false, error: 'Stocarea statisticilor nu este configurată.' }, 503, origin);
      if (typeof env.ORDERS_ADMIN_PASSWORD !== 'string' || env.ORDERS_ADMIN_PASSWORD.length < 14) {
        return json({ ok: false, error: 'Administrarea comenzilor nu este configurată.' }, 503, origin);
      }
      if (!await hasAdminPassword(request, env)) return json({ ok: false, error: 'Parola nu este corectă.' }, 401, origin);
      try {
        await env.ORDERS_STATUS.put(SITE_VISITS_RESET_KEY, crypto.randomUUID());
        return json({ ok: true }, 200, origin);
      } catch {
        return json({ ok: false, error: 'Nu am putut reseta numărul de vizite.' }, 503, origin);
      }
    }
    if (pathname === '/admin/settings' && (request.method === 'GET' || request.method === 'POST')) {
      if (!env.ORDERS_STATUS) return json({ ok: false, error: 'Stocarea configurărilor nu este disponibilă.' }, 503, origin);
      if (typeof env.ORDERS_ADMIN_PASSWORD !== 'string' || env.ORDERS_ADMIN_PASSWORD.length < 14) {
        return json({ ok: false, error: 'Administrarea comenzilor nu este configurată.' }, 503, origin);
      }
      if (!await hasAdminPassword(request, env)) return json({ ok: false, error: 'Parola nu este corectă.' }, 401, origin);
      if (request.method === 'GET') {
        try {
          return json(await getAdminSettings(env), 200, origin);
        } catch {
          return json({ ok: false, error: 'Nu am putut încărca setările site-ului.' }, 503, origin);
        }
      }
      let update;
      try {
        update = validateAdminSettings(await request.json());
      } catch (error) {
        return json({ ok: false, error: error.message || 'Setările site-ului nu sunt valide.' }, 400, origin);
      }
      try {
        await env.ORDERS_STATUS.put(ADMIN_SETTINGS_KEY, JSON.stringify(update));
        return json(update, 200, origin);
      } catch {
        return json({ ok: false, error: 'Nu am putut salva setările site-ului.' }, 503, origin);
      }
    }
    if (pathname.startsWith('/admin/reviews/') && request.method === 'POST') {
      if (!env.ORDERS_STATUS) return json({ ok: false, error: 'Stocarea recenziilor nu este configurată.' }, 503, origin);
      if (typeof env.ORDERS_ADMIN_PASSWORD !== 'string' || env.ORDERS_ADMIN_PASSWORD.length < 14) {
        return json({ ok: false, error: 'Administrarea comenzilor nu este configurată.' }, 503, origin);
      }
      if (!await hasAdminPassword(request, env)) return json({ ok: false, error: 'Parola nu este corectă.' }, 401, origin);
      const id = pathname.slice('/admin/reviews/'.length);
      if (!/^\d{13}-[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/iu.test(id)) {
        return json({ ok: false, error: 'Recenzia nu a fost găsită.' }, 404, origin);
      }
      let update;
      try {
        update = await request.json();
      } catch {
        return json({ ok: false, error: 'Datele recenziei nu sunt valide.' }, 400, origin);
      }
      if (!update || !['approve', 'reject'].includes(update.action)) {
        return json({ ok: false, error: 'Alege dacă aprobi sau respingi recenzia.' }, 400, origin);
      }
      const key = `${REVIEWS_PREFIX}${id}`;
      try {
        const review = await env.ORDERS_STATUS.get(key, { type: 'json' });
        if (!review || review.status !== 'pending') return json({ ok: false, error: 'Recenzia nu a fost găsită.' }, 404, origin);
        if (update.action === 'approve') {
          review.status = 'approved';
          await env.ORDERS_STATUS.put(key, JSON.stringify(review), { metadata: reviewMetadata(review) });
        } else {
          await env.ORDERS_STATUS.delete(key);
        }
        return json({ ok: true }, 200, origin);
      } catch {
        return json({ ok: false, error: 'Nu am putut actualiza recenzia.' }, 503, origin);
      }
    }
    if (pathname === '/admin/status' && request.method === 'POST') {
      if (!env.ORDERS_STATUS) return json({ ok: false, error: 'Stocarea stării comenzilor nu este configurată.' }, 503, origin);
      if (typeof env.ORDERS_ADMIN_PASSWORD !== 'string' || env.ORDERS_ADMIN_PASSWORD.length < 14) {
        return json({ ok: false, error: 'Configurează o parolă de administrare de cel puțin 14 caractere.' }, 503, origin);
      }
      if (!await hasAdminPassword(request, env)) return json({ ok: false, error: 'Parola nu este corectă.' }, 401, origin);
      let update;
      try {
        update = await request.json();
      } catch {
        return json({ ok: false, error: 'Datele stării comenzilor nu sunt valide.' }, 400, origin);
      }
      if (!update || typeof update.closed !== 'boolean'
        || (update.message !== undefined && (typeof update.message !== 'string' || update.message.length > 200))) {
        return json({ ok: false, error: 'Datele stării comenzilor nu sunt valide.' }, 400, origin);
      }
      const status = {
        closed: update.closed,
        message: update.closed
          ? (typeof update.message === 'string' && update.message.trim() ? update.message.trim() : 'Comenzile sunt închise momentan.')
          : 'Comenzile sunt deschise.',
        updatedAt: new Date().toISOString(),
      };
      try {
        await env.ORDERS_STATUS.put(ORDERS_STATUS_KEY, JSON.stringify(status));
        return json(status, 200, origin);
      } catch {
        return json({ ok: false, error: 'Nu am putut salva starea comenzilor.' }, 503, origin);
      }
    }
    if (pathname !== '/') return json({ ok: false, error: 'Rută negăsită.' }, 404, origin);
    if (request.method !== 'POST') return json({ ok: false, error: 'Metodă nepermisă.' }, 405, origin);
    if (!env.ORDERS_STATUS) return json({ ok: false, error: 'Stocarea stării comenzilor nu este configurată.' }, 503, origin);
    if (!env.PROMO_DB) return json({ ok: false, error: 'Baza de date D1 pentru comenzile noi nu este configurată.' }, 503, origin);
    let settings;
    try {
      settings = await getAdminSettings(env);
    } catch {
      return json({ ok: false, error: 'Nu am putut verifica setările de livrare.' }, 503, origin);
    }
    try {
      const status = await getOrdersStatus(env);
      if (status.closed) return json({ ok: false, error: status.message }, 503, origin);
    } catch {
      return json({ ok: false, error: 'Nu am putut verifica starea comenzilor. Încearcă din nou.' }, 503, origin);
    }
    let order;
    try {
      order = await request.json();
    } catch {
      return json({ ok: false, error: 'Datele comenzii nu sunt valide.' }, 400, origin);
    }

    const limits = { name: 120, phone: 40, locality: 100, street: 200, details: 300, promoCode: 32 };
    for (const [field, max] of Object.entries(limits)) {
      if (field === 'promoCode' && order[field] === undefined) continue;
      if (typeof order[field] !== 'string' || (field !== 'details' && field !== 'promoCode' && !order[field].trim()) || order[field].length > max) {
        return json({ ok: false, error: 'Verifică datele formularului și încearcă din nou.' }, 400, origin);
      }
    }
    if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
      return json({ ok: false, error: 'Serverul Telegram nu este configurat.' }, 503, origin);
    }

    let storePhoneNumbers;
    try {
      storePhoneNumbers = parseStorePhoneNumbers(env.STORE_PHONE_NUMBERS);
    } catch {
      return json({ ok: false, error: 'Configurarea numerelor magazinelor nu este validă.' }, 503, origin);
    }
    if (typeof order.details !== 'string') {
      return json({ ok: false, error: 'Verifică datele formularului și încearcă din nou.' }, 400, origin);
    }

    const baseFee = settings.deliveryFees[order.locality];
    if (baseFee === undefined) {
      return json({ ok: false, error: 'Localitatea sau prețul livrării nu este valid.' }, 400, origin);
    }

    let orders = order.orders;
    if (!Array.isArray(orders) && typeof order.store === 'string' && typeof order.items === 'string') {
      orders = [{ store: order.store, items: order.items }];
    }
    if (!Array.isArray(orders) || orders.length < 1 || orders.length > ALLOWED_STORES.length) {
      return json({ ok: false, error: 'Adaugă produse pentru cel puțin un magazin.' }, 400, origin);
    }

    const seenStores = new Set();
    for (const entry of orders) {
      if (!entry || typeof entry.store !== 'string' || !ALLOWED_STORES.includes(entry.store)
        || seenStores.has(entry.store) || typeof entry.items !== 'string'
        || !entry.items.trim() || entry.items.length > 3000) {
        return json({ ok: false, error: 'Verifică magazinele și produsele introduse.' }, 400, origin);
      }
      seenStores.add(entry.store);
    }
    const closedStore = orders.find(entry => !isStoreAvailable(settings, entry.store));
    if (closedStore) {
      return json({ ok: false, error: `Magazinul ${closedStore.store} este închis momentan.` }, 409, origin);
    }

    const storeSurcharge = Math.max(0, orders.length - 1) * 10;
    const undiscountedFee = baseFee + storeSurcharge;
    let standardDiscount = 0;
    let promoCode = (order.promoCode || '').trim().toUpperCase();
    let promoProgress;
    let deliveryDiscount = 0;
    if (promoCode) {
      if (!/^[A-Z0-9_-]{3,32}$/u.test(promoCode)) {
        return json({ ok: false, error: 'Codul promoțional nu este valid.' }, 400, origin);
      }
    }
    try {
      const phoneDigits = order.phone.replace(/\D/gu, '');
      const entry = promoCode || (phoneDigits.length >= 7 && phoneDigits.length <= 15)
        ? await getPromoEntry(env, null, order.phone)
        : null;
      if (entry && promoCode && entry.code !== promoCode) {
        return json({ ok: false, error: PROMO_PHONE_LOCKED_MESSAGE }, 409, origin);
      }
      if (promoCode && !entry) {
        return json({ ok: false, error: 'Codul promoțional a expirat sau nu a fost validat. Aplică din nou codul pentru acest număr de telefon.' }, 409, origin);
      }
      if (entry) {
        const promo = promoSettingsFromEntry(entry);
        promoCode = promo.code;
        promoProgress = await getPromoProgress(env, promo, entry);
      } else if (promoCode) {
        const promo = settings.promos.find(item => item.code === promoCode && item.enabled);
        if (!promo) return json({ ok: false, error: 'Codul promoțional nu există sau nu mai este activ.' }, 400, origin);
      }
    } catch (error) {
      const invalidPhone = isPromoPhoneError(error);
      return json({
        ok: false,
        error: invalidPhone || error.code === 'PROMO_PHONE_LOCKED' ? error.message : 'Serviciul de promoții nu este disponibil.',
      }, invalidPhone ? 400 : error.code === 'PROMO_PHONE_LOCKED' ? 409 : 503, origin);
    }
    if (promoProgress) {
      standardDiscount = !promoProgress.discountUsed && promoProgress.completedOrders === 0
        ? promoProgress.discount
        : 0;
      const appliedStandardDiscount = Math.min(undiscountedFee, standardDiscount);
      promoProgress.appliedLoyaltyBonus = Math.min(
        promoProgress.loyaltyBonus,
        undiscountedFee - appliedStandardDiscount,
      );
      deliveryDiscount = appliedStandardDiscount + promoProgress.appliedLoyaltyBonus;
    }
    const expectedFee = undiscountedFee - deliveryDiscount;
    const standardFee = undiscountedFee - Math.min(undiscountedFee, standardDiscount);
    if (order.deliveryFee !== expectedFee && order.deliveryFee !== standardFee) {
      return json({ ok: false, error: 'Localitatea sau prețul livrării nu este valid.' }, 400, origin);
    }

    const subtotals = orders.map(getProductSubtotal);
    const productsCents = subtotals.reduce((sum, subtotal) => sum + subtotal.cents, 0);
    const productsComplete = subtotals.every(subtotal => subtotal.complete);
    const productAmountLine = productsComplete
      ? `Suma produselor: ${formatAmount(productsCents)} lei`
      : productsCents
        ? `Suma produselor cu preț indicat: ${formatAmount(productsCents)} lei (prețuri lipsă la unele produse)`
        : 'Suma produselor: de confirmat (prețurile nu sunt scrise pentru toate produsele)';
    const totalCents = productsCents + expectedFee * 100;
    const paymentTotalLine = productsComplete
      ? `TOTAL DE PLATĂ: ${formatAmount(totalCents)} lei`
      : `TOTAL PARȚIAL: ${formatAmount(totalCents)} lei (nu include produsele fără preț indicat)`;

    if (promoProgress) {
      try {
        const currentEntry = await getPromoEntry(env, null, order.phone);
        const currentProgress = currentEntry
          ? await getPromoProgress(env, promoSettingsFromEntry(currentEntry), currentEntry)
          : null;
        if (!currentProgress || currentProgress.entryId !== promoProgress.entryId
          || currentProgress.completedOrders !== promoProgress.completedOrders
          || currentProgress.rewardUsed !== promoProgress.rewardUsed) {
          return json({ ok: false, error: 'O comandă pentru acest cod tocmai a fost înregistrată. Verifică reducerea și trimite din nou comanda.' }, 409, origin);
        }
      } catch {
        return json({ ok: false, error: 'Nu am putut verifica starea codului promoțional. Încearcă din nou.' }, 503, origin);
      }
    }

    const localityLine = `Localitate: ${order.locality}`;
    const text = [
      '🛍 COMANDĂ NOUĂ',
      ...orders.flatMap(entry => [
        `\n🏬 ${entry.store}`,
        ...(storePhoneNumbers[entry.store] || []).map(contact => `📞 ${contact.label ? `${contact.label}: ` : ''}${contact.number}`),
        entry.items.trim(),
      ]),
      '',
      `Client: ${order.name.trim()}`,
      `Telefon: ${order.phone.trim()}`,
      productAmountLine,
      deliveryDiscount > 0 && promoCode ? `Cod promoțional: ${promoCode}` : '',
      deliveryDiscount ? `Reducere la livrare: −${deliveryDiscount} lei${promoProgress.appliedLoyaltyBonus ? ` (include reducerea pentru livrarea a ${promoProgress.rewardOrder}-a: ${promoProgress.appliedLoyaltyBonus} lei)` : ''}` : '',
      `Livrare: ${expectedFee} lei`,
      storeSurcharge
        ? `Adaos pentru ${orders.length - 1} ${orders.length === 2 ? 'magazin suplimentar' : 'magazine suplimentare'}: ${storeSurcharge} lei`
        : '',
      `Adresă: ${order.street.trim()}`,
      order.details.trim() ? `Detalii: ${order.details.trim()}` : '',
      localityLine,
      paymentTotalLine,
    ].filter(Boolean).join('\n');
    const localityOffset = text.indexOf(localityLine);
    const paymentTotalOffset = text.length - paymentTotalLine.length;
    const reviewToken = crypto.randomUUID();
    const reviewOrderKey = await getReviewOrderKey(reviewToken);
    try {
      await env.ORDERS_STATUS.put(reviewOrderKey, JSON.stringify({
        orderId: crypto.randomUUID(),
        status: 'available',
        createdAt: new Date().toISOString(),
      }));
    } catch {
      return json({ ok: false, error: 'Nu am putut pregăti recenzia pentru această comandă.' }, 503, origin);
    }

    const orderRecordId = crypto.randomUUID();
    try {
      await env.PROMO_DB.prepare(`
        INSERT INTO orders (
          id, status, promo_entry_id, promo_order_number, promo_code, delivery_fee, delivery_discount, loyalty_bonus, created_at
        ) VALUES (?, 'pending', ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        orderRecordId,
        promoProgress?.entryId || null,
        promoProgress ? promoProgress.completedOrders + 1 : null,
        promoProgress?.code || null,
        expectedFee,
        deliveryDiscount,
        promoProgress?.appliedLoyaltyBonus || 0,
        Date.now(),
      ).run();
    } catch (error) {
      await discardReviewOrderToken(env, reviewOrderKey);
      if (error instanceof Error && (
        error.message.includes('orders_one_pending_promo_idx')
        || error.message.includes('orders_unique_promo_order_idx')
      )) {
        return json({ ok: false, error: 'O comandă pentru acest cod tocmai a fost înregistrată sau este în curs de procesare. Verifică starea înainte să trimiți alta.' }, 409, origin);
      }
      console.error('Nu s-a putut salva comanda în D1 înainte de trimitere:', error);
      return json({ ok: false, error: 'Nu am putut salva comanda în baza de date. Încearcă din nou.' }, 503, origin);
    }

    let telegramResponse;
    try {
      telegramResponse = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: env.TELEGRAM_CHAT_ID,
          text,
          entities: [
            { type: 'bold', offset: localityOffset, length: localityLine.length },
            { type: 'bold', offset: paymentTotalOffset, length: paymentTotalLine.length },
          ],
        }),
      });
    } catch {
      await discardReviewOrderToken(env, reviewOrderKey);
      await updateOrderRecordStatus(env, orderRecordId, 'rejected');
      return json({ ok: false, error: 'Nu am putut contacta Telegram. Încearcă din nou.' }, 502, origin);
    }
    const telegramResult = await telegramResponse.json().catch(() => ({}));
    if (!telegramResponse.ok || !telegramResult.ok) {
      await discardReviewOrderToken(env, reviewOrderKey);
      await updateOrderRecordStatus(env, orderRecordId, 'rejected');
      return json({ ok: false, error: 'Telegram nu a acceptat mesajul. Verifică configurarea botului.' }, 502, origin);
    }
    const acceptedAt = Date.now();
    const orderRecorded = await updateOrderRecordStatus(env, orderRecordId, 'accepted', acceptedAt);
    let promoStatus = null;
    if (promoProgress && orderRecorded) {
      const completedOrders = promoProgress.completedOrders + 1;
      const rewardUsed = promoProgress.rewardUsed || promoProgress.appliedLoyaltyBonus > 0;
      const discountUsed = promoProgress.discountUsed || standardDiscount > 0;
      promoStatus = {
        code: promoProgress.code,
        discount: promoProgress.discount,
        reward: promoProgress.reward,
        rewardOrder: promoProgress.rewardOrder,
        completedOrders,
        ordersUntilReward: Math.max(0, promoProgress.rewardOrder - completedOrders),
        used: rewardUsed || discountUsed,
        expiresAt: promoProgress.expiresAt,
      };
    }
    let statisticsRecorded = true;
    try {
      const orderDate = getChisinauDate(new Date());
      await env.ORDERS_STATUS.put(`${SITE_ORDERS_PREFIX}${orderDate}:${crypto.randomUUID()}`, '1', {
        expirationTtl: 400 * 24 * 60 * 60,
        metadata: { totalCents: productsComplete ? totalCents : null },
      });
    } catch (error) {
      statisticsRecorded = false;
      console.error('Comanda a fost trimisă, dar nu s-a putut înregistra statistica:', error);
    }
    return json({
      ok: true,
      reviewToken,
      orderRecorded,
      statisticsRecorded,
      promoRecorded: !promoProgress || orderRecorded,
      promoCode: promoProgress?.code || '',
      promoStatus,
      deliveryDiscount,
      loyaltyBonus: promoProgress?.appliedLoyaltyBonus || 0,
    }, 200, origin);
  },
};
