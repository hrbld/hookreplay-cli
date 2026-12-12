import test from 'node:test';
import assert from 'node:assert/strict';
import { parseEventLine } from '../src/hookreplay.ts';

test('rejects invalid json', () => {
  assert.throws(() => parseEventLine('{', 3), /line 3: invalid JSON/);
});

test('rejects non-object json', () => {
  assert.throws(() => parseEventLine('[]', 4), /line 4: expected a JSON object/);
});
