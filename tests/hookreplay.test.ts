import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalBody, signPayload, verifySignature } from '../src/hmac.ts';
import { parseArgs, parseEventLine } from '../src/hookreplay.ts';

test('canonical body sorts keys recursively', () => {
  const body = canonicalBody({ z: 1, a: { d: 4, c: 3 } });
  assert.equal(body, '{"a":{"c":3,"d":4},"z":1}');
});

test('signature round trip', () => {
  const secret = 'dev-secret';
  const body = '{"hello":"world"}';
  const header = signPayload(secret, body);
  assert.match(header, /^sha256=[0-9a-f]{64}$/);
  assert.equal(verifySignature(secret, body, header), true);
  assert.equal(verifySignature(secret, body, `${header}0`), false);
});

test('parse args keeps defaults', () => {
  const options = parseArgs(['events.jsonl']);
  assert.notEqual(options, null);
  assert.equal(options?.file, 'events.jsonl');
  assert.equal(options?.dryRun, false);
  assert.equal(options?.secretEnv, 'HOOK_SECRET');
});

test('parse args reads dry run and delay', () => {
  const options = parseArgs(['events.jsonl', '--dry-run', '--delay', '250', '--header', 'x-signature']);
  assert.equal(options?.dryRun, true);
  assert.equal(options?.delayMs, 250);
  assert.equal(options?.header, 'x-signature');
});

test('parse event line uses payload body', () => {
  const event = parseEventLine('{"id":"evt_1","payload":{"b":2,"a":1},"headers":{"X-Test":"yes"}}', 1);
  assert.equal(event.id, 'evt_1');
  assert.equal(event.body, '{"a":1,"b":2}');
  assert.equal(event.headers['x-test'], 'yes');
});
