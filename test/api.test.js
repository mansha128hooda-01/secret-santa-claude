import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, drawNames } from '../server.js';

test('drawNames never gives anyone themselves and covers everyone', () => {
  for (let n = 2; n <= 30; n++) {
    const ids = Array.from({ length: n }, (_, i) => 'p' + i);
    for (let k = 0; k < 50; k++) {
      const pairs = drawNames(ids);
      assert.deepEqual(Object.keys(pairs).sort(), [...ids].sort());
      assert.deepEqual(Object.values(pairs).sort(), [...ids].sort());
      for (const [a, b] of Object.entries(pairs)) assert.notEqual(a, b);
    }
  }
});

async function withServer(fn) {
  const server = createServer();
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body, token) => {
    const res = await fetch(base + path, {
      method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
  };
  try { await fn(call, base); } finally { server.close(); }
}

const NEW_GROUP = {
  name: 'Design team Santa', date: '2026-12-19', cap: 1500,
  members: [{ name: 'Riya', pin: '4821' }, { name: 'Arjun' }, { name: 'Meera', pin: '1962' }],
  questions: [{ id: 'love', text: 'What do you love?', required: true }, { id: 'link', text: 'Wishlist', required: false, kind: 'link' }],
};

test('full flow: create, join, answer, draw, reveal', async () => {
  await withServer(async (call) => {
    assert.equal((await call('POST', '/api/groups', { ...NEW_GROUP, members: NEW_GROUP.members.slice(0, 2) })).status, 400);
    assert.equal((await call('POST', '/api/groups', { ...NEW_GROUP, members: [...NEW_GROUP.members, { name: 'riya' }] })).status, 400);

    const created = await call('POST', '/api/groups', NEW_GROUP);
    assert.equal(created.status, 200);
    const { id, adminToken } = created.body;
    const admin = created.body.group;
    assert.match(admin.members[1].initialPin, /^\d{4}$/);

    // Public view hides PINs and tokens
    const pub = await call('GET', `/api/groups/${id}`);
    assert.equal(JSON.stringify(pub.body).includes('4821'), false);
    assert.equal('adminToken' in pub.body, false);
    assert.equal((await call('GET', '/api/groups/nope')).status, 404);

    // Admin endpoints need the token
    assert.equal((await call('GET', `/api/admin/${id}`, null, 'wrong')).status, 403);
    assert.equal((await call('GET', `/api/admin/${id}`, null, adminToken)).status, 200);
    assert.equal((await call('POST', `/api/admin/${id}/draw`, {}, adminToken)).status, 409, 'cannot draw before everyone answers');

    const tokens = {};
    for (const m of admin.members) {
      const bad = await call('POST', `/api/groups/${id}/login`, { memberId: m.id, pin: m.initialPin === '0000' ? '1111' : '0000' });
      assert.equal(bad.status, 401);
      assert.equal(bad.body.triesLeft, 2);
      const ok = await call('POST', `/api/groups/${id}/login`, { memberId: m.id, pin: m.initialPin });
      assert.equal(ok.status, 200);
      assert.equal(ok.body.mustSetPin, true);
      tokens[m.id] = ok.body.token;
      assert.equal((await call('POST', '/api/me/pin', { pin: '9999' }, ok.body.token)).status, 200);
      const me = await call('GET', '/api/me', null, ok.body.token);
      assert.equal(me.body.me.mustSetPin, false);
      assert.equal(me.body.giftee, undefined);
    }
    // Organiser can no longer see a PIN once people set their own
    const after = await call('GET', `/api/admin/${id}`, null, adminToken);
    assert.ok(after.body.members.every((m) => m.initialPin === null));

    for (const m of admin.members) {
      const r = await call('PUT', '/api/me/answers', { answers: { love: 'Coffee, ' + m.name }, final: true }, tokens[m.id]);
      assert.equal(r.body.complete, true);
    }
    const ready = await call('GET', `/api/groups/${id}`);
    assert.ok(ready.body.members.every((m) => m.answered));

    const drawn = await call('POST', `/api/admin/${id}/draw`, {}, adminToken);
    assert.equal(drawn.status, 200);
    assert.equal((await call('POST', `/api/admin/${id}/draw`, {}, adminToken)).status, 409);

    const receivers = new Set();
    for (const m of admin.members) {
      const me = await call('GET', '/api/me', null, tokens[m.id]);
      assert.ok(me.body.giftee);
      assert.notEqual(me.body.giftee.id, m.id);
      assert.equal(me.body.giftee.answers.love, 'Coffee, ' + me.body.giftee.name);
      receivers.add(me.body.giftee.id);
    }
    assert.equal(receivers.size, admin.members.length);

    const b = await call('POST', '/api/me/bought', { bought: true }, tokens[admin.members[0].id]);
    assert.equal(b.body.bought, true);
  });
});

test('PIN lockout after 3 wrong tries, and organiser reset', async () => {
  await withServer(async (call) => {
    const { body } = await call('POST', '/api/groups', NEW_GROUP);
    const riya = body.group.members[0];
    for (const left of [2, 1, 0]) {
      const r = await call('POST', `/api/groups/${body.id}/login`, { memberId: riya.id, pin: '0000' });
      assert.equal(r.body.triesLeft, left);
    }
    assert.equal((await call('POST', `/api/groups/${body.id}/login`, { memberId: riya.id, pin: '4821' })).status, 429);
    const reset = await call('POST', `/api/admin/${body.id}/reset-pin`, { memberId: riya.id }, body.adminToken);
    const newPin = reset.body.members[0].initialPin;
    assert.equal((await call('POST', `/api/groups/${body.id}/login`, { memberId: riya.id, pin: newPin })).status, 200);
  });
});

test('serves the app shell for client routes', async () => {
  await withServer(async (call, base) => {
    const res = await fetch(base + '/g/abc/who');
    assert.equal(res.status, 200);
    assert.match(await res.text(), /<main id="app"/);
    const traversal = await fetch(base + '/../server.js');
    assert.doesNotMatch(await traversal.text(), /createServer/);
  });
});
