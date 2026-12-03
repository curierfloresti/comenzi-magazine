import test from 'node:test';
import assert from 'node:assert/strict';
import worker from './worker.js';

const ORIGIN = 'https://curierfloresti.github.io';
const PASSWORD = 'test-admin-password';
const DEVICE_ID = '11111111-1111-4111-8111-111111111111';

class MemoryKV {
  constructor() {
    this.values = new Map();
    this.metadata = new Map();
  }

  async get(key, options = {}) {
    const value = this.values.get(key);
    if (value === undefined) return null;
    return options.type === 'json' ? JSON.parse(value) : value;
  }

  async put(key, value, options = {}) {
    this.values.set(key, value);
    this.metadata.set(key, options.metadata);
  }

  async delete(key) {
    this.values.delete(key);
    this.metadata.delete(key);
  }

  async list({ prefix, limit }) {
    return {
      keys: [...this.values.keys()].filter(key => key.startsWith(prefix)).sort().slice(0, limit)
        .map(name => ({ name, metadata: this.metadata.get(name) })),
    };
  }
}

function createEnv() {
  return {
    ORDERS_STATUS: new MemoryKV(),
    ORDERS_ADMIN_PASSWORD: PASSWORD,
  };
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

test('reviews stay private until approved by an authenticated admin', async () => {
  const env = createEnv();
  const submitted = await worker.fetch(makeRequest('/reviews', {
    method: 'POST',
    body: { deviceId: DEVICE_ID, name: 'Ana', rating: 5, speedRating: 4, comment: 'Foarte bun și rapid.' },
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
});

test('rejects invalid ratings and comments', async () => {
  const env = createEnv();
  const response = await worker.fetch(makeRequest('/reviews', {
    method: 'POST',
    body: { deviceId: DEVICE_ID, rating: 6, speedRating: 3, comment: 'OK' },
  }), env);
  assert.equal(response.status, 400);
  assert.equal(env.ORDERS_STATUS.values.size, 0);
});

test('requires a valid browser device token', async () => {
  const env = createEnv();
  const response = await worker.fetch(makeRequest('/reviews', {
    method: 'POST',
    body: { rating: 5, speedRating: 5, comment: 'Foarte mulțumit.' },
  }), env);
  assert.equal(response.status, 400);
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
  await worker.fetch(makeRequest('/reviews', {
    method: 'POST',
    body: { deviceId: DEVICE_ID, rating: 4, speedRating: 5, comment: 'Livrare foarte rapidă.' },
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
  assert.equal([...env.ORDERS_STATUS.values.keys()].filter(key => key.startsWith('review-device:')).length, 1);

  const publicResponse = await worker.fetch(makeRequest('/reviews'), env);
  assert.deepEqual((await readJson(publicResponse)).reviews, []);
});

test('allows only one review from the same browser device token', async () => {
  const env = createEnv();
  const body = { deviceId: DEVICE_ID, rating: 5, speedRating: 5, comment: 'Foarte mulțumit.' };
  const first = await worker.fetch(makeRequest('/reviews', { method: 'POST', body }), env);
  const duplicate = await worker.fetch(makeRequest('/reviews', { method: 'POST', body }), env);

  assert.equal(first.status, 201);
  assert.equal(duplicate.status, 409);
  assert.equal((await readJson(duplicate)).error, 'De pe acest dispozitiv a fost deja trimisă o recenzie.');
  assert.equal([...env.ORDERS_STATUS.values.keys()].filter(key => key.startsWith('review:')).length, 1);
});
