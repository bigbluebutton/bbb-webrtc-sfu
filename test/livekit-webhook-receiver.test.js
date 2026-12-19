'use strict';

const path = require('path');

// node-config reads this once, on the first require('config').
process.env.NODE_CONFIG_DIR = path.join(__dirname, 'config');

const crypto = require('crypto');
const http = require('http');
const { once } = require('events');
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const LiveKitWebhookReceiver = require('../lib/livekit/livekit-webhook-receiver.js');

const KEY = 'key';
const SECRET = 'secret'.repeat(8);
const BODY = JSON.stringify({ event: 'room_started', id: 'EV_1', room: { name: 'room-1' } });

const freePort = async () => {
  const server = http.createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  server.close();
  await once(server, 'close');
  return port;
};

describe('LiveKit webhook receiver', () => {
  let sdk;
  let receiver;
  let url;
  let onEvent;
  const events = [];

  before(async () => {
    sdk = await import('livekit-server-sdk');
    const port = await freePort();
    url = `http://127.0.0.1:${port}/webhook`;
    receiver = new LiveKitWebhookReceiver(sdk, {}, 'ws://127.0.0.1:1', KEY, SECRET, port, '/webhook', {
      emitEvent: (name) => onEvent(name),
    });
    receiver.init();
    await once(receiver._server, 'listening');
  });

  after(() => receiver.stop());

  beforeEach(() => {
    events.length = 0;
    onEvent = (name) => events.push(name);
  });

  const token = ({ secret = SECRET, body = BODY, sha256 } = {}) => {
    const at = new sdk.AccessToken(KEY, secret, { ttl: '5m' });
    at.sha256 = sha256 ?? crypto.createHash('sha256').update(body).digest('base64');
    return at.toJwt();
  };

  const post = async (authorization) => {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/webhook+json', ...(authorization && { authorization }) },
      body: BODY,
    });
    await response.text();
    return response.status;
  };

  it('accepts a signed webhook and emits its event', async () => {
    assert.equal(await post(await token()), 200);
    assert.deepEqual(events, ['webhookEvent', 'room_started']);
  });

  it('answers 401 to a webhook it cannot authenticate', async () => {
    const refused = {
      'no token': undefined,
      'not a token': 'nonsense',
      'a token signed with another secret': await token({ secret: 'other'.repeat(8) }),
      'a token for another body': await token({ body: '{}' }),
      'a token without a checksum': await token({ sha256: '' }),
    };

    for (const [name, authorization] of Object.entries(refused)) {
      assert.equal(await post(authorization), 401, name);
    }
    assert.deepEqual(events, []);
  });

  it('answers 500 when handling an authentic webhook fails', async () => {
    onEvent = () => { throw new Error('gateway down'); };
    assert.equal(await post(await token()), 500);
  });
});
