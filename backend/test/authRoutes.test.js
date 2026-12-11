import assert from 'node:assert/strict';
import express from 'express';
import test from 'node:test';
import authRoutes from '../routes/auth.js';

test('login requires a role selected from the supported account types', async t => {
  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRoutes);
  const server = app.listen(0);
  t.after(() => new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
  }));
  await new Promise(resolve => server.once('listening', resolve));

  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}/api/auth/login`;
  const missingRole = await fetch(baseUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'citizen@example.com', password: 'a-password' })
  });
  assert.equal(missingRole.status, 400);
  assert.equal((await missingRole.json()).message, 'Choose a valid login type.');

  const invalidRole = await fetch(baseUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'citizen@example.com', password: 'a-password', role: 'SUPERUSER' })
  });
  assert.equal(invalidRole.status, 400);
  assert.equal((await invalidRole.json()).message, 'Choose a valid login type.');
});
