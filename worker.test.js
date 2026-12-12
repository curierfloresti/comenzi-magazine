import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { doesScratchWin, isScratchEventActive } from './worker.js';

const ORIGIN = 'https://curierfloresti.github.io';
const PASSWORD = 'test-admin-password';
const ORDER_TOKEN = '22222222-2222-4222-8222-222222222222';

class MemoryKV {
  constructor() {
    this.values = new Map();
    this.metadata = new Map();
    this.expirationTtls = new Map();
  }

  async get(key, options = {}) {
    const value = this.values.get(key);
    if (value === undefined) return null;
    return options.type === 'json' ? JSON.parse(value) : value;
  }

  async put(key, value, options = {}) {
    this.values.set(key, value);
    this.metadata.set(key, options.metadata);
    if (options.expirationTtl) this.expirationTtls.set(key, options.expirationTtl);
  }

  async delete(key) {
    this.values.delete(key);
    this.metadata.delete(key);
    this.expirationTtls.delete(key);
  }

  async list({ prefix, limit, cursor }) {
    const entries = [...this.values.keys()].filter(key => key.startsWith(prefix)).sort();
    const start = cursor ? Number(cursor) : 0;
    const names = entries.slice(start, start + limit);
    return {
      keys: names.map(name => ({ name, metadata: this.metadata.get(name) })),
      list_complete: start + names.length >= entries.length,
      cursor: start + names.length < entries.length ? String(start + names.length) : undefined,
    };
  }
}

class MemoryD1 {
  constructor() {
    this.entries = new Map();
    this.orders = new Map();
    this.scratchAttempts = new Map();
  }

  prepare(query) {
    return {
      bind: (...values) => ({
        run: async () => {
          if (query.includes('INSERT OR IGNORE INTO scratch_attempts')) {
            const [browserHash, drawDate, won, promoCode, createdAt] = values;
            const key = `${browserHash}:${drawDate}`;
            if (this.scratchAttempts.has(key)) return { success: true, meta: { changes: 0 } };
            this.scratchAttempts.set(key, {
              browser_hash: browserHash,
              draw_date: drawDate,
              won,
              promo_code: promoCode,
              created_at: createdAt,
            });
            return { success: true, meta: { changes: 1 } };
          }
          if (query.includes('DELETE FROM promo_entries')) {
            for (const [key, entry] of this.entries) {
              if (entry.expires_at <= values[0]) this.entries.delete(key);
            }
            return { success: true };
          }
          if (query.includes('INSERT INTO orders')) {
            const [id, promo_entry_id, promo_order_number, promo_code, delivery_fee, delivery_discount, loyalty_bonus, created_at] = values;
            if (promo_entry_id && [...this.orders.values()].some(order =>
              order.promo_entry_id === promo_entry_id
              && order.promo_order_number === promo_order_number
              && ['pending', 'accepted'].includes(order.status))) {
              throw new Error('orders_unique_promo_order_idx');
            }
            if (promo_entry_id && [...this.orders.values()].some(order =>
              order.promo_entry_id === promo_entry_id && order.status === 'pending')) {
              throw new Error('orders_one_pending_promo_idx');
            }
            this.orders.set(id, {
              id, status: 'pending', promo_entry_id, promo_order_number, promo_code,
              delivery_fee, delivery_discount, loyalty_bonus, created_at, accepted_at: null,
            });
            return { success: true };
          }
          if (query.includes('UPDATE promo_entries')) {
            const [first_order_at, expires_at, id] = values;
            const entry = [...this.entries.values()].find(record => record.id === id);
            if (entry && entry.first_order_at === null) Object.assign(entry, { first_order_at, expires_at });
            return { success: true };
          }
          if (query.includes('UPDATE orders')) {
            const [status, accepted_at, id] = values;
            const order = this.orders.get(id);
            if (order) Object.assign(order, { status, accepted_at });
            return { success: true, meta: { changes: order ? 1 : 0 } };
          }
          const [id, phone_hash, phone, code, promo_type, discount, reward, reward_order, entered_at, expires_at] = values;
          const existing = this.entries.get(phone_hash);
          if (!existing || existing.expires_at <= entered_at) {
            this.entries.set(phone_hash, {
              id, phone_hash, phone, code, promo_type, discount, reward, reward_order, entered_at, expires_at,
              first_order_at: null,
            });
          }
          return { success: true };
        },
        first: async () => {
          if (query.includes('FROM scratch_attempts')) {
            const [browserHash, drawDate] = values;
            if (browserHash === undefined) return null;
            return this.scratchAttempts.get(`${browserHash}:${drawDate}`) || null;
          }
          if (query.includes('SELECT COUNT(*) AS completed_orders')) {
            const [entryId] = values;
            const orders = [...this.orders.values()]
              .filter(order => order.promo_entry_id === entryId && ['accepted', 'pending'].includes(order.status));
            return {
              completed_orders: orders.length,
              reward_used: orders.some(order => order.loyalty_bonus > 0) ? 1 : 0,
            };
          }
          const [phoneHash, now] = values;
          const entry = this.entries.get(phoneHash);
          return entry?.expires_at > now ? { ...entry } : null;
        },
        all: async () => ({
          results: [...this.entries.values()]
            .filter(entry => entry.expires_at > values[0])
            .sort((left, right) => left.expires_at - right.expires_at)
            .map(entry => ({ ...entry })),
        }),
      }),
    };
  }
}

function createEnv() {
  return {
    ORDERS_STATUS: new MemoryKV(),
    ORDERS_ADMIN_PASSWORD: PASSWORD,
    PROMO_DB: new MemoryD1(),
  };
}

async function reviewOrderKey(token) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));
  return `review-order:${Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('')}`;
}

async function seedReviewOrder(env, token = ORDER_TOKEN) {
  await env.ORDERS_STATUS.put(await reviewOrderKey(token), JSON.stringify({
    orderId: crypto.randomUUID(),
    status: 'available',
    createdAt: new Date().toISOString(),
  }));
  return token;
}

function makeRequest(path, { method = 'GET', body, password } = {}) {
  const headers = { Origin: ORIGIN };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (password) headers.Authorization = `Bearer ${password}`;
  return new Request(`https://worker.example${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function readJson(response) {
  return response.json();
}

test('admin authentication issues a 30-day session that logout revokes', async () => {
  const env = createEnv();
  const invalid = await worker.fetch(makeRequest('/admin/auth', {
    method: 'POST', password: 'wrong-password',
  }), env);
  assert.equal(invalid.status, 401);

  const authenticated = await worker.fetch(makeRequest('/admin/auth', {
    method: 'POST', password: PASSWORD,
  }), env);
  assert.equal(authenticated.status, 200);
  const { sessionToken } = await readJson(authenticated);
  assert.match(sessionToken, /^[\da-f]{64}$/u);
  assert.equal([...env.ORDERS_STATUS.values.keys()].some(key => key.includes(sessionToken)), false);
  const sessionKey = [...env.ORDERS_STATUS.values.keys()].find(key => key.startsWith('admin-session:'));
  assert.ok(sessionKey);
  assert.equal(env.ORDERS_STATUS.expirationTtls.get(sessionKey), 30 * 24 * 60 * 60);

  const status = await worker.fetch(makeRequest('/status', { password: sessionToken }), env);
  assert.equal(status.status, 200);

  const renewed = await worker.fetch(makeRequest('/admin/auth', {
    method: 'POST', password: sessionToken,
  }), env);
  assert.equal(renewed.status, 200);
  assert.equal((await readJson(renewed)).sessionToken, sessionToken);

  const logout = await worker.fetch(makeRequest('/admin/logout', {
    method: 'POST', password: sessionToken,
  }), env);
  assert.equal(logout.status, 200);
  assert.equal(env.ORDERS_STATUS.values.has(sessionKey), false);
  const revokedAdminRequest = await worker.fetch(makeRequest('/admin/reviews', { password: sessionToken }), env);
  assert.equal(revokedAdminRequest.status, 401);
});

test('records each site access and protects daily, weekly, monthly, and yearly statistics', async () => {
  const env = createEnv();
  const dateParts = new Intl.DateTimeFormat('en', {
    timeZone: 'Europe/Chisinau',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const currentDate = `${dateParts.find(part => part.type === 'year').value}-${dateParts.find(part => part.type === 'month').value}-${dateParts.find(part => part.type === 'day').value}`;
  for (let index = 0; index < 1001; index += 1) {
    await env.ORDERS_STATUS.put(`site-visit:${currentDate}:${String(index).padStart(4, '0')}`, '1');
  }
  await env.ORDERS_STATUS.put('site-visit:2000-01-01:older-visit', '1');
  await env.ORDERS_STATUS.put(`site-order:${currentDate}:one-order`, '1', {
    metadata: { totalCents: 12345 },
  });
  await env.ORDERS_STATUS.put('site-order:2000-01-01:older-order', '1');
  await env.ORDERS_STATUS.put('review:approved', '{}', {
    metadata: { status: 'approved', rating: 5 },
  });
  await env.ORDERS_STATUS.put('review:pending', '{}', {
    metadata: { status: 'pending', rating: 1 },
  });

  const firstVisit = await worker.fetch(makeRequest('/visit', { method: 'POST' }), env);
  const secondVisit = await worker.fetch(makeRequest('/visit', { method: 'POST' }), env);
  assert.equal(firstVisit.status, 200);
  assert.equal(secondVisit.status, 200);

  const unauthorized = await worker.fetch(makeRequest('/admin/statistics'), env);
  assert.equal(unauthorized.status, 401);

  const statistics = await worker.fetch(makeRequest('/admin/statistics', { password: PASSWORD }), env);
  assert.equal(statistics.status, 200);
  assert.deepEqual(await readJson(statistics), {
    day: 1003, week: 1003, month: 1003, year: 1003,
    ordersDay: 1, ordersWeek: 1, ordersMonth: 1, ordersYear: 1,
    salesDayCents: 12345, salesWeekCents: 12345, salesMonthCents: 12345, salesYearCents: 12345,
    approvedReviews: 1, averageRating: 5,
  });
});

test('admin can reset visits without changing order statistics', async () => {
  const env = createEnv();
  const dateParts = new Intl.DateTimeFormat('en', {
    timeZone: 'Europe/Chisinau',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const currentDate = `${dateParts.find(part => part.type === 'year').value}-${dateParts.find(part => part.type === 'month').value}-${dateParts.find(part => part.type === 'day').value}`;
  await env.ORDERS_STATUS.put(`site-visit:${currentDate}:old-one`, '1');
  await env.ORDERS_STATUS.put(`site-visit:${currentDate}:old-two`, '1');
  await env.ORDERS_STATUS.put(`site-order:${currentDate}:one-order`, '1', {
    metadata: { totalCents: 5000 },
  });

  const unauthorized = await worker.fetch(makeRequest('/admin/statistics/reset-visits', { method: 'POST' }), env);
  assert.equal(unauthorized.status, 401);

  const reset = await worker.fetch(makeRequest('/admin/statistics/reset-visits', {
    method: 'POST',
    password: PASSWORD,
  }), env);
  assert.equal(reset.status, 200);
  const afterReset = await readJson(await worker.fetch(makeRequest('/admin/statistics', { password: PASSWORD }), env));
  assert.equal(afterReset.day, 0);
  assert.equal(afterReset.week, 0);
  assert.equal(afterReset.month, 0);
  assert.equal(afterReset.year, 0);
  assert.equal(afterReset.ordersDay, 1);
  assert.equal(afterReset.salesDayCents, 5000);

  const newVisit = await worker.fetch(makeRequest('/visit', { method: 'POST' }), env);
  assert.equal(newVisit.status, 200);
  const afterNewVisit = await readJson(await worker.fetch(makeRequest('/admin/statistics', { password: PASSWORD }), env));
  assert.equal(afterNewVisit.day, 1);
  assert.equal(afterNewVisit.ordersDay, 1);
});

test('admin can save valid site settings, but public users cannot edit them', async t => {
  const env = createEnv();
  const publicConfig = await worker.fetch(makeRequest('/config'), env);
  assert.equal(publicConfig.status, 200);
  const publicSettings = await readJson(publicConfig);
  assert.equal(Object.hasOwn(publicSettings, 'promos'), false);
  const settings = await readJson(await worker.fetch(makeRequest('/admin/settings', { password: PASSWORD }), env));
  settings.announcement = 'Livrările sunt active.';
  settings.deliveryFees['Localitate de test'] = 42;
  settings.stores['Farmacie'].enabled = false;

  const unauthorized = await worker.fetch(makeRequest('/admin/settings', {
    method: 'POST',
    body: settings,
  }), env);
  assert.equal(unauthorized.status, 401);

  const saved = await worker.fetch(makeRequest('/admin/settings', {
    method: 'POST',
    password: PASSWORD,
    body: settings,
  }), env);
  assert.equal(saved.status, 200);
  assert.equal((await readJson(await worker.fetch(makeRequest('/config'), env))).announcement, 'Livrările sunt active.');
  env.TELEGRAM_BOT_TOKEN = 'test-token';
  env.TELEGRAM_CHAT_ID = 'test-chat';
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
  const closedStoreOrder = await worker.fetch(makeRequest('/', {
    method: 'POST',
    body: {
      name: 'Ana',
      phone: '+37360123456',
      locality: 'Florești',
      street: 'Strada 1',
      details: '',
      deliveryFee: 50,
      orders: [{ store: 'Farmacie', items: 'Medicament' }],
    },
  }), env);
  assert.equal(closedStoreOrder.status, 409);

  const newLocalityOrder = await worker.fetch(makeRequest('/', {
    method: 'POST',
    body: {
      name: 'Ana',
      phone: '+37360123456',
      locality: 'Localitate de test',
      street: 'Strada 1',
      details: '',
      deliveryFee: 42,
      orders: [{ store: 'Samurai Sushi', items: 'Sushi' }],
    },
  }), env);
  assert.equal(newLocalityOrder.status, 200);
});

test('existing saved settings without promo codes migrate without losing values', async () => {
  const env = createEnv();
  const oldSettings = await readJson(await worker.fetch(makeRequest('/admin/settings', { password: PASSWORD }), env));
  delete oldSettings.promos;
  oldSettings.announcement = 'Mesaj păstrat.';
  oldSettings.deliveryFees.Florești = 77;
  await env.ORDERS_STATUS.put('admin-settings', JSON.stringify(oldSettings));

  const migrated = await readJson(await worker.fetch(makeRequest('/admin/settings', { password: PASSWORD }), env));
  assert.deepEqual(migrated.promos, []);
  assert.equal(migrated.announcement, 'Mesaj păstrat.');
  assert.equal(migrated.deliveryFees.Florești, 77);
});

test('admin settings reject invalid delivery fees and store hours', async () => {
  const env = createEnv();
  const settings = await readJson(await worker.fetch(makeRequest('/admin/settings', { password: PASSWORD }), env));
  settings.deliveryFees.Florești = -1;
  const invalidFee = await worker.fetch(makeRequest('/admin/settings', {
    method: 'POST',
    password: PASSWORD,
    body: settings,
  }), env);
  assert.equal(invalidFee.status, 400);

  settings.deliveryFees.Florești = 50;
  settings.stores.Farmacie.opening = '20:00';
  settings.stores.Farmacie.closing = '08:00';
  const invalidHours = await worker.fetch(makeRequest('/admin/settings', {
    method: 'POST',
    password: PASSWORD,
    body: settings,
  }), env);
  assert.equal(invalidHours.status, 400);

  settings.stores.Farmacie.opening = '09:00';
  settings.stores.Farmacie.closing = '19:30';
  settings.promos = [{ code: 'BADORDER', enabled: true, discount: 0, reward: 10, rewardOrder: 11 }];
  const invalidRewardThreshold = await worker.fetch(makeRequest('/admin/settings', {
    method: 'POST', password: PASSWORD, body: settings,
  }), env);
  assert.equal(invalidRewardThreshold.status, 400);
});

test('requires D1 before validating promo codes or accepting new orders', async () => {
  const env = createEnv();
  env.PROMO_DB = undefined;
  const promoResponse = await worker.fetch(makeRequest('/promo/validate', {
    method: 'POST', body: { code: 'SHIP10', phone: '061234567' },
  }), env);
  assert.equal(promoResponse.status, 503);

  const orderResponse = await worker.fetch(makeRequest('/', { method: 'POST', body: {} }), env);
  assert.equal(orderResponse.status, 503);
  assert.match((await readJson(orderResponse)).error, /D1/u);
});

test('scratch event runs once per browser per Chisinau day and uses active instant discounts', async () => {
  assert.equal(doesScratchWin(0x7fffffff), true);
  assert.equal(doesScratchWin(0x80000000), false);
  assert.equal(isScratchEventActive('2026-12-11'), true);
  assert.equal(isScratchEventActive('2026-12-30'), true);
  assert.equal(isScratchEventActive('2026-12-31'), false);

  const env = createEnv();
  const settings = await readJson(await worker.fetch(makeRequest('/admin/settings', { password: PASSWORD }), env));
  settings.promos = [
    { code: 'SHIP10', enabled: true, discount: 10, reward: 0 },
    { code: 'FIFTH', enabled: true, discount: 0, reward: 20 },
    { code: 'OFF20', enabled: false, discount: 20, reward: 0 },
  ];
  await worker.fetch(makeRequest('/admin/settings', {
    method: 'POST', password: PASSWORD, body: settings,
  }), env);

  const publicStatus = await readJson(await worker.fetch(makeRequest('/scratch/status'), env));
  assert.deepEqual(publicStatus, { ok: true, active: true });

  const browserId = '33333333-3333-4333-8333-333333333333';
  const draw = () => worker.fetch(makeRequest('/scratch/draw', {
    method: 'POST', body: { browserId },
  }), env);
  const invalid = await worker.fetch(makeRequest('/scratch/draw', {
    method: 'POST', body: { browserId: 'not-a-browser-id' },
  }), env);
  assert.equal(invalid.status, 400);

  const [firstResponse, concurrentResponse] = await Promise.all([draw(), draw()]);
  const first = await readJson(firstResponse);
  const concurrent = await readJson(concurrentResponse);
  assert.equal(firstResponse.status, 200);
  assert.equal(typeof first.won, 'boolean');
  if (first.won) {
    assert.equal(first.code, 'SHIP10');
    assert.equal(first.discount, 10);
  }
  assert.deepEqual(concurrent, first);
  assert.deepEqual(await readJson(await draw()), first);
  assert.equal(env.PROMO_DB.scratchAttempts.size, 1);

  settings.promos = [{ code: 'FIFTH', enabled: true, discount: 0, reward: 20 }];
  await worker.fetch(makeRequest('/admin/settings', {
    method: 'POST', password: PASSWORD, body: settings,
  }), env);
  assert.deepEqual(await readJson(await worker.fetch(makeRequest('/scratch/status'), env)), {
    ok: true, active: false,
  });
});

test('one phone can reserve one code for 30 days and selected discounts track later orders automatically', async t => {
  const env = createEnv();
  env.TELEGRAM_BOT_TOKEN = 'test-token';
  env.TELEGRAM_CHAT_ID = 'test-chat';
  const telegramMessages = [];
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    telegramMessages.push(JSON.parse(options.body));
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  });
  const settings = await readJson(await worker.fetch(makeRequest('/admin/settings', { password: PASSWORD }), env));
  settings.promos = [
    { code: 'SECOND5', enabled: true, discount: 0, reward: 5, rewardOrder: 2 },
    { code: 'OTHER5', enabled: true, discount: 5, reward: 0 },
  ];
  const saved = await worker.fetch(makeRequest('/admin/settings', {
    method: 'POST', password: PASSWORD, body: settings,
  }), env);
  assert.equal(saved.status, 200);

  const validation = await worker.fetch(makeRequest('/promo/validate', {
    method: 'POST', body: { code: 'SECOND5', phone: '+37360123456' },
  }), env);
  const validationResult = await readJson(validation);
  assert.equal(validationResult.ok, true);
  assert.equal(validationResult.reward, 5);
  assert.equal(validationResult.rewardOrder, 2);
  assert.equal(validationResult.ordersUntilReward, 2);
  assert.ok(validationResult.expiresAt - Date.now() > 29 * 24 * 60 * 60 * 1000);
  const expirationFromApplication = validationResult.expiresAt;

  const otherCode = await worker.fetch(makeRequest('/promo/validate', {
    method: 'POST', body: { code: 'OTHER5', phone: '+37360123456' },
  }), env);
  assert.equal(otherCode.status, 409);

  const order = (deliveryFee, promoCode = '') => worker.fetch(makeRequest('/', {
    method: 'POST',
    body: {
      name: 'Ana', phone: '+37360123456', locality: 'Florești', street: 'Strada 1', details: '',
      deliveryFee, promoCode,
      orders: [{ store: 'Samurai Sushi', items: 'Sushi — 100 lei' }],
    },
  }), env);
  const firstOrderResponse = await order(50, 'SECOND5');
  const firstOrder = await readJson(firstOrderResponse);
  assert.equal(firstOrder.loyaltyBonus, 0);
  assert.equal(firstOrder.promoStatus.ordersUntilReward, 1);
  assert.equal(firstOrder.promoStatus.expiresAt, expirationFromApplication);
  assert.doesNotMatch(telegramMessages.at(-1).text, /Cod promoțional:/u);
  assert.match(telegramMessages.at(-1).text, /Localitate: Florești\nTOTAL DE PLATĂ:/u);
  assert.ok(telegramMessages.at(-1).entities.some(entity =>
    entity.type === 'bold'
    && telegramMessages.at(-1).text.slice(entity.offset, entity.offset + entity.length) === 'Localitate: Florești'));
  const firstExpiry = firstOrder.promoStatus.expiresAt;
  const secondOrder = await readJson(await order(45));
  assert.equal(secondOrder.deliveryDiscount, 5);
  assert.equal(secondOrder.loyaltyBonus, 5);
  assert.equal(secondOrder.promoStatus.used, true);
  assert.equal(secondOrder.promoStatus.expiresAt, firstExpiry);
  assert.match(telegramMessages.at(-1).text, /Cod promoțional: SECOND5/u);

  const statusResponse = await worker.fetch(makeRequest('/promo/status', {
    method: 'POST', body: { phone: '+37360123456' },
  }), env);
  const status = await readJson(statusResponse);
  assert.equal(status.active, true);
  assert.equal(status.code, 'SECOND5');
  assert.equal(status.used, true);

  const thirdCode = await worker.fetch(makeRequest('/promo/validate', {
    method: 'POST', body: { code: 'OTHER5', phone: '+37360123456' },
  }), env);
  assert.equal(thirdCode.status, 409);
});

test('only one order can redeem a phone promo at a time', async t => {
  const env = createEnv();
  env.TELEGRAM_BOT_TOKEN = 'test-token';
  env.TELEGRAM_CHAT_ID = 'test-chat';
  let telegramCalls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    telegramCalls += 1;
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  });
  const settings = await readJson(await worker.fetch(makeRequest('/admin/settings', { password: PASSWORD }), env));
  settings.promos = [{ code: 'ONCE5', enabled: true, discount: 5, reward: 0 }];
  await worker.fetch(makeRequest('/admin/settings', {
    method: 'POST', password: PASSWORD, body: settings,
  }), env);
  await worker.fetch(makeRequest('/promo/validate', {
    method: 'POST', body: { code: 'ONCE5', phone: '+37360123456' },
  }), env);
  const body = {
    name: 'Ana', phone: '+37360123456', locality: 'Florești', street: 'Strada 1', details: '',
    deliveryFee: 45, promoCode: 'ONCE5',
    orders: [{ store: 'Samurai Sushi', items: 'Sushi — 100 lei' }],
  };
  const responses = await Promise.all([
    worker.fetch(makeRequest('/', { method: 'POST', body }), env),
    worker.fetch(makeRequest('/', { method: 'POST', body }), env),
  ]);
  assert.equal(responses.filter(response => response.status === 200).length, 1);
  assert.equal(responses.filter(response => response.status === 409).length, 1);
  assert.equal(telegramCalls, 1);
});

test('promo discounts apply once and scheduled rewards apply at the configured delivery', async t => {
  const env = createEnv();
  env.TELEGRAM_BOT_TOKEN = 'test-token';
  env.TELEGRAM_CHAT_ID = 'test-chat';
  const settings = await readJson(await worker.fetch(makeRequest('/admin/settings', { password: PASSWORD }), env));
  settings.promos.push({ code: 'SHIP10', enabled: true, discount: 5, reward: 20 });
  settings.promos.push({ code: 'CAP30', enabled: true, discount: 30, reward: 50 });
  const saved = await worker.fetch(makeRequest('/admin/settings', {
    method: 'POST',
    password: PASSWORD,
    body: settings,
  }), env);
  assert.equal(saved.status, 200);

  const validation = await worker.fetch(makeRequest('/promo/validate', {
    method: 'POST',
    body: { code: 'ship10', phone: '+37360123456' },
  }), env);
  const validationResult = await readJson(validation);
  assert.equal(validationResult.ok, true);
  assert.equal(validationResult.code, 'SHIP10');
  assert.equal(validationResult.discount, 5);
  assert.equal(validationResult.reward, 20);
  assert.equal(validationResult.rewardOrder, 5);
  assert.ok(validationResult.expiresAt > Date.now());

  const telegramMessages = [];
  const telegramPayloads = [];
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const payload = JSON.parse(options.body);
    telegramPayloads.push(payload);
    telegramMessages.push(payload.text);
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  });
  const baseOrder = {
    name: 'Ana',
    phone: '+373 (60) 123-456',
    locality: 'Florești',
    street: 'Strada 1',
    details: '',
    deliveryFee: 45,
    promoCode: 'ship10',
    orders: [{ store: 'Samurai Sushi', items: 'Sushi — 100 lei' }],
  };
  for (let index = 0; index < 4; index += 1) {
    const response = await worker.fetch(makeRequest('/', {
      method: 'POST',
      body: { ...baseOrder, deliveryFee: index === 0 ? 45 : 50, promoCode: index === 0 ? 'ship10' : '' },
    }), env);
    assert.equal(response.status, 200);
    assert.equal((await readJson(response)).deliveryDiscount, index === 0 ? 5 : 0);
  }
  env.ORDERS_ADMIN_PASSWORD = 'rotated-admin-password';
  const fifthResponse = await worker.fetch(makeRequest('/', {
    method: 'POST',
    body: { ...baseOrder, phone: '+373 60 123 456', deliveryFee: 30, promoCode: '' },
  }), env);
  assert.equal(fifthResponse.status, 200, await fifthResponse.clone().text());
  const fifthOrder = await readJson(fifthResponse);
  assert.equal(fifthOrder.deliveryDiscount, 20);
  assert.equal(fifthOrder.loyaltyBonus, 20);
  assert.match(telegramMessages.at(-1), /Reducere la livrare: −20 lei/u);
  assert.ok(telegramPayloads.at(-1).entities.some(entity =>
    entity.type === 'bold'
    && telegramPayloads.at(-1).text.slice(entity.offset, entity.offset + entity.length) === 'Localitate: Florești'));
  const promoOrders = [...env.PROMO_DB.orders.values()].filter(order => order.promo_code === 'SHIP10' && order.status === 'accepted');
  assert.equal(promoOrders.length, 5);
  assert.ok(promoOrders.every(order => !JSON.stringify(order).includes('37360123456')));
  const cappedOrder = { ...baseOrder, phone: '+37360987654', promoCode: 'CAP30', deliveryFee: 20 };
  assert.equal((await worker.fetch(makeRequest('/promo/validate', {
    method: 'POST',
    body: { code: 'CAP30', phone: cappedOrder.phone },
  }), env)).status, 200);
  for (let index = 0; index < 4; index += 1) {
    const response = await worker.fetch(makeRequest('/', {
      method: 'POST',
      body: {
        ...cappedOrder,
        deliveryFee: index === 0 ? 20 : 50,
        promoCode: index === 0 ? 'CAP30' : '',
      },
    }), env);
    assert.equal(response.status, 200);
    assert.equal((await readJson(response)).deliveryDiscount, index === 0 ? 30 : 0);
  }
  const cappedFifth = await worker.fetch(makeRequest('/', {
    method: 'POST',
    body: { ...cappedOrder, deliveryFee: 0, promoCode: '' },
  }), env);
  assert.equal(cappedFifth.status, 200);
  const cappedResult = await readJson(cappedFifth);
  assert.equal(cappedResult.deliveryDiscount, 50);
  assert.equal(cappedResult.loyaltyBonus, 50);
  assert.match(telegramMessages.at(-1), /include reducerea pentru livrarea a 5-a: 50 lei/u);
});

test('promo validation and orders do not restrict the phone prefix', async () => {
  const env = createEnv();
  const settings = await readJson(await worker.fetch(makeRequest('/admin/settings', { password: PASSWORD }), env));
  settings.promos = [{ code: 'SHIP10', enabled: true, discount: 10, reward: 0 }];
  const saved = await worker.fetch(makeRequest('/admin/settings', {
    method: 'POST',
    password: PASSWORD,
    body: settings,
  }), env);
  assert.equal(saved.status, 200);

  for (const phone of ['061234567', '071234567', '091234567']) {
    const promoResponse = await worker.fetch(makeRequest('/promo/validate', {
      method: 'POST',
      body: { code: 'SHIP10', phone },
    }), env);
    assert.equal(promoResponse.status, 200);
    assert.equal((await readJson(promoResponse)).ok, true);

    const orderResponse = await worker.fetch(makeRequest('/', {
      method: 'POST',
      body: {
        name: 'Ana',
        phone,
        locality: 'Florești',
        street: 'Strada 1',
        details: '',
        deliveryFee: 45,
        orders: [{ store: 'Samurai Sushi', items: 'Sushi' }],
      },
    }), env);
    assert.equal(orderResponse.status, 503);
    assert.equal((await readJson(orderResponse)).error, 'Serverul Telegram nu este configurat.');
  }
});

test('promo codes can apply instant discounts or rewards at the configured delivery count', async t => {
  const env = createEnv();
  env.TELEGRAM_BOT_TOKEN = 'test-token';
  env.TELEGRAM_CHAT_ID = 'test-chat';
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
  const settings = await readJson(await worker.fetch(makeRequest('/admin/settings', { password: PASSWORD }), env));
  settings.promos = [
    { code: 'FIFTH', enabled: true, discount: 0, reward: 20 },
    { code: 'FIFTH2', enabled: true, discount: 0, reward: 10 },
    { code: 'EVERY', enabled: true, discount: 10, reward: 0 },
  ];
  assert.equal((await worker.fetch(makeRequest('/admin/settings', { method: 'POST', password: PASSWORD, body: settings }), env)).status, 200);
  for (const [code, discount] of [
    ['FIFTH', 0],
    ['FIFTH2', 0],
    ['EVERY', 10],
  ]) {
    const phone = code === 'FIFTH' ? '+37360123456' : code === 'FIFTH2' ? '+37360987654' : '+37360222222';
    const response = await worker.fetch(makeRequest('/promo/validate', { method: 'POST', body: { code, phone } }), env);
    const validation = await readJson(response);
    assert.equal(validation.ok, true);
    assert.equal(validation.code, code);
    assert.equal(validation.discount, discount);
    assert.equal(validation.reward, code === 'EVERY' ? 0 : code === 'FIFTH' ? 20 : 10);
    assert.equal(validation.rewardOrder, code === 'EVERY' ? null : 5);
    assert.ok(validation.expiresAt > Date.now());
    const orderCount = code === 'EVERY' ? 6 : 5;
    for (let index = 1; index <= orderCount; index += 1) {
      const body = {
        name: 'Ana', phone, locality: 'Florești', street: 'Strada 1', details: '',
        deliveryFee: 50 - (index === 1 ? discount : code === 'FIFTH' && index === 5 ? 20 : code === 'FIFTH2' && index === 5 ? 10 : 0),
        promoCode: index === 1 ? code : '',
        orders: [{ store: 'Samurai Sushi', items: 'Sushi — 100 lei' }],
      };
      const order = await worker.fetch(makeRequest('/', { method: 'POST', body }), env);
      assert.equal(order.status, 200);
      const result = await readJson(order);
      const expectedBonus = code === 'FIFTH' && index === 5 ? 20 : code === 'FIFTH2' && index === 5 ? 10 : 0;
      assert.equal(result.deliveryDiscount, expectedBonus || (index === 1 ? discount : 0));
      assert.equal(result.loyaltyBonus, expectedBonus);
    }
  }
  const reusedPromoValidation = await worker.fetch(makeRequest('/promo/validate', {
    method: 'POST',
    body: { code: 'FIFTH', phone: '+37360123456' },
  }), env);
  assert.equal(reusedPromoValidation.status, 200);
  assert.equal((await readJson(reusedPromoValidation)).used, true);
  const reusedPromoOrder = await worker.fetch(makeRequest('/', {
    method: 'POST',
    body: {
      name: 'Ana', phone: '+37360123456', locality: 'Florești', street: 'Strada 1', details: '',
      deliveryFee: 50, promoCode: '',
      orders: [{ store: 'Samurai Sushi', items: 'Sushi — 100 lei' }],
    },
  }), env);
  assert.equal(reusedPromoOrder.status, 200);
  assert.equal((await readJson(reusedPromoOrder)).deliveryDiscount, 0);
  settings.promos.push({ code: 'NONE', enabled: true, discount: 0, reward: 0 });
  assert.equal((await worker.fetch(makeRequest('/admin/settings', { method: 'POST', password: PASSWORD, body: settings }), env)).status, 400);
});

test('promo entries expire after 30 days and a new window resets only that code phone progress', async t => {
  const env = createEnv();
  env.TELEGRAM_BOT_TOKEN = 'test-token';
  env.TELEGRAM_CHAT_ID = 'test-chat';
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
  const settings = await readJson(await worker.fetch(makeRequest('/admin/settings', { password: PASSWORD }), env));
  settings.promos = [
    { code: 'FOURTH', enabled: true, discount: 0, reward: 20, rewardOrder: 4 },
    { code: 'INSTANT', enabled: true, discount: 10, reward: 0 },
  ];
  assert.equal((await worker.fetch(makeRequest('/admin/settings', {
    method: 'POST', password: PASSWORD, body: settings,
  }), env)).status, 200);

  const phone = '+373 60 123 456';
  const validate = async code => worker.fetch(makeRequest('/promo/validate', {
    method: 'POST', body: { code, phone },
  }), env);
  const firstValidation = await readJson(await validate('FOURTH'));
  assert.equal(firstValidation.rewardOrder, 4);
  assert.equal(firstValidation.reward, 20);
  assert.ok(firstValidation.expiresAt - Date.now() > 29 * 24 * 60 * 60 * 1000);

  const secondValidation = await readJson(await validate('FOURTH'));
  assert.equal(secondValidation.expiresAt, firstValidation.expiresAt);
  const secondCode = await validate('INSTANT');
  assert.equal(secondCode.status, 409);
  const entry = [...env.PROMO_DB.entries.values()].find(record => record.code === 'FOURTH');
  entry.entered_at = Date.now() - 15 * 24 * 60 * 60 * 1000 - 60 * 1000;
  entry.expires_at = entry.entered_at + 30 * 24 * 60 * 60 * 1000;
  const midWindowValidation = await readJson(await validate('FOURTH'));
  assert.equal(midWindowValidation.expiresAt, entry.expires_at);
  assert.ok(midWindowValidation.expiresAt - Date.now() > 14 * 24 * 60 * 60 * 1000);
  assert.ok(midWindowValidation.expiresAt - Date.now() < 15 * 24 * 60 * 60 * 1000);
  assert.equal((await validate('INSTANT')).status, 409);
  const adminList = await worker.fetch(makeRequest('/admin/promo-entries', { password: PASSWORD }), env);
  assert.equal(adminList.status, 200);
  const entries = (await readJson(adminList)).entries;
  assert.equal(entries.length, 1);
  assert.ok(entries.some(entry => entry.code === 'FOURTH' && entry.phone === phone && entry.rewardOrder === 4));
  assert.equal(entries[0].expiresAt, entry.expires_at);
  assert.ok(entries[0].daysRemaining > 0);
  assert.equal((await worker.fetch(makeRequest('/admin/promo-entries'), env)).status, 401);

  const submitOrder = async deliveryFee => worker.fetch(makeRequest('/', {
    method: 'POST',
    body: {
      name: 'Ana', phone, locality: 'Florești', street: 'Strada 1', details: '',
      deliveryFee, promoCode: 'FOURTH',
      orders: [{ store: 'Samurai Sushi', items: 'Sushi — 100 lei' }],
    },
  }), env);
  for (let index = 0; index < 3; index += 1) {
    const response = await submitOrder(50);
    assert.equal(response.status, 200);
    assert.equal((await readJson(response)).loyaltyBonus, 0);
  }
  const firstExpiry = entry.expires_at;
  assert.ok(firstExpiry < Number.MAX_SAFE_INTEGER);
  const fourthOrder = await submitOrder(30);
  assert.equal(fourthOrder.status, 200);
  assert.equal((await readJson(fourthOrder)).loyaltyBonus, 20);
  assert.equal([...env.PROMO_DB.entries.values()][0].expires_at, firstExpiry);

  entry.expires_at = Date.now() - 1;
  const expiredOrder = await submitOrder(50);
  assert.equal(expiredOrder.status, 409);

  const renewed = await readJson(await validate('FOURTH'));
  assert.ok(renewed.expiresAt > Date.now());
  for (let index = 0; index < 3; index += 1) {
    assert.equal((await readJson(await submitOrder(50))).loyaltyBonus, 0);
  }
  assert.equal((await readJson(await submitOrder(30))).loyaltyBonus, 20);
});

test('reviews stay private until approved by an authenticated admin', async () => {
  const env = createEnv();
  const orderToken = await seedReviewOrder(env);
  const submitted = await worker.fetch(makeRequest('/reviews', {
    method: 'POST',
    body: { orderToken, name: 'Ana', rating: 5, speedRating: 4, comment: 'Foarte bun și rapid.' },
  }), env);
  assert.equal(submitted.status, 201);

  const publicBeforeApproval = await worker.fetch(makeRequest('/reviews'), env);
  assert.deepEqual((await readJson(publicBeforeApproval)).reviews, []);

  const unauthorized = await worker.fetch(makeRequest('/admin/reviews'), env);
  assert.equal(unauthorized.status, 401);

  const pendingResponse = await worker.fetch(makeRequest('/admin/reviews', { password: PASSWORD }), env);
  const [pending] = (await readJson(pendingResponse)).reviews;
  assert.equal(pending.name, 'Ana');
  assert.equal(pending.rating, 5);
  assert.equal(pending.speedRating, 4);

  const approval = await worker.fetch(makeRequest(`/admin/reviews/${pending.id}`, {
    method: 'POST',
    password: PASSWORD,
    body: { action: 'approve' },
  }), env);
  assert.equal(approval.status, 200);

  const publicAfterApproval = await worker.fetch(makeRequest('/reviews'), env);
  const [published] = (await readJson(publicAfterApproval)).reviews;
  assert.equal(published.comment, 'Foarte bun și rapid.');

  const duplicate = await worker.fetch(makeRequest('/reviews', {
    method: 'POST',
    body: { orderToken, rating: 5, speedRating: 5, comment: 'A doua recenzie.' },
  }), env);
  assert.equal(duplicate.status, 409);
});

test('rejects invalid ratings and comments', async () => {
  const env = createEnv();
  const orderToken = await seedReviewOrder(env);
  const response = await worker.fetch(makeRequest('/reviews', {
    method: 'POST',
    body: { orderToken, rating: 6, speedRating: 3, comment: 'OK' },
  }), env);
  assert.equal(response.status, 400);
  assert.equal([...env.ORDERS_STATUS.values.keys()].filter(key => key.startsWith('review:')).length, 0);
  assert.equal((await env.ORDERS_STATUS.get(await reviewOrderKey(orderToken), { type: 'json' })).status, 'available');
});

test('requires a token created by a successful order', async () => {
  const env = createEnv();
  const response = await worker.fetch(makeRequest('/reviews', {
    method: 'POST',
    body: { orderToken: ORDER_TOKEN, rating: 5, speedRating: 5, comment: 'Foarte mulțumit.' },
  }), env);
  assert.equal(response.status, 403);
  assert.equal(env.ORDERS_STATUS.values.size, 0);
});

test('silently discards submissions caught by the honeypot', async () => {
  const env = createEnv();
  const response = await worker.fetch(makeRequest('/reviews', {
    method: 'POST',
    body: { website: 'bot-filled', rating: 5, speedRating: 5, comment: 'Spam review' },
  }), env);
  assert.equal(response.status, 200);
  assert.equal(env.ORDERS_STATUS.values.size, 0);
});

test('rejects and permanently deletes reviews from the moderation queue', async () => {
  const env = createEnv();
  const orderToken = await seedReviewOrder(env);
  await worker.fetch(makeRequest('/reviews', {
    method: 'POST',
    body: { orderToken, rating: 4, speedRating: 5, comment: 'Livrare foarte rapidă.' },
  }), env);

  const pendingResponse = await worker.fetch(makeRequest('/admin/reviews', { password: PASSWORD }), env);
  const [pending] = (await readJson(pendingResponse)).reviews;
  const rejection = await worker.fetch(makeRequest(`/admin/reviews/${pending.id}`, {
    method: 'POST',
    password: PASSWORD,
    body: { action: 'reject' },
  }), env);
  assert.equal(rejection.status, 200);
  assert.equal([...env.ORDERS_STATUS.values.keys()].filter(key => key.startsWith('review:')).length, 0);

  const publicResponse = await worker.fetch(makeRequest('/reviews'), env);
  assert.deepEqual((await readJson(publicResponse)).reviews, []);
});

test('allows a new review after each separate order', async () => {
  const env = createEnv();
  const firstToken = await seedReviewOrder(env, ORDER_TOKEN);
  const secondToken = await seedReviewOrder(env, '33333333-3333-4333-8333-333333333333');
  for (const orderToken of [firstToken, secondToken]) {
    const response = await worker.fetch(makeRequest('/reviews', {
      method: 'POST',
      body: { orderToken, rating: 5, speedRating: 5, comment: 'Foarte mulțumit.' },
    }), env);
    assert.equal(response.status, 201);
  }
  assert.equal([...env.ORDERS_STATUS.values.keys()].filter(key => key.startsWith('review:')).length, 2);
});

test('issues a separate review token for each order accepted by Telegram', async t => {
  const env = createEnv();
  env.TELEGRAM_BOT_TOKEN = 'test-token';
  env.TELEGRAM_CHAT_ID = 'test-chat';
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
  const body = {
    name: 'Ana',
    phone: '+37360123456',
    locality: 'Gvozdova',
    street: 'Strada 1',
    details: '',
    deliveryFee: 90,
    orders: [{ store: 'Samurai Sushi', items: 'Medicament — 100 lei' }],
  };

  const firstResponse = await worker.fetch(makeRequest('/', { method: 'POST', body }), env);
  const secondResponse = await worker.fetch(makeRequest('/', { method: 'POST', body }), env);
  const first = await readJson(firstResponse);
  const second = await readJson(secondResponse);

  assert.equal(firstResponse.status, 200);
  assert.equal(secondResponse.status, 200);
  assert.match(first.reviewToken, /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/iu);
  assert.notEqual(first.reviewToken, second.reviewToken);
  assert.equal((await env.ORDERS_STATUS.get(await reviewOrderKey(first.reviewToken), { type: 'json' })).status, 'available');
  assert.equal((await env.ORDERS_STATUS.get(await reviewOrderKey(second.reviewToken), { type: 'json' })).status, 'available');
  assert.equal([...env.ORDERS_STATUS.values.keys()].filter(key => key.startsWith('site-order:')).length, 2);
  assert.deepEqual([...env.ORDERS_STATUS.metadata.entries()]
    .filter(([key]) => key.startsWith('site-order:'))
    .map(([, metadata]) => metadata.totalCents), [19000, 19000]);
});

test('accepts the new Pensiunea La Iepuraș and Spital delivery fees', async t => {
  const env = createEnv();
  env.TELEGRAM_BOT_TOKEN = 'test-token';
  env.TELEGRAM_CHAT_ID = 'test-chat';
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
  const baseOrder = {
    name: 'Ana',
    phone: '+37360123456',
    street: 'Strada 1',
    details: '',
    orders: [{ store: 'Samurai Sushi', items: 'Medicament' }],
  };

  for (const [locality, deliveryFee] of [['Pensiunea La Iepuraș', 85], ['Spital', 55]]) {
    const response = await worker.fetch(makeRequest('/', {
      method: 'POST',
      body: { ...baseOrder, locality, deliveryFee },
    }), env);
    assert.equal(response.status, 200, `${locality} should accept a ${deliveryFee} lei fee`);
  }
});

test('removes review eligibility when Telegram rejects the order', async t => {
  const env = createEnv();
  env.TELEGRAM_BOT_TOKEN = 'test-token';
  env.TELEGRAM_CHAT_ID = 'test-chat';
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ ok: false }), { status: 200 }));
  const response = await worker.fetch(makeRequest('/', {
    method: 'POST',
    body: {
      name: 'Ana',
      phone: '+37360123456',
      locality: 'Florești',
      street: 'Strada 1',
      details: '',
      deliveryFee: 50,
      orders: [{ store: 'Samurai Sushi', items: 'Medicament' }],
    },
  }), env);

  assert.equal(response.status, 502);
  assert.equal([...env.ORDERS_STATUS.values.keys()].filter(key => key.startsWith('review-order:')).length, 0);
});
