import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseVerdict } from './verdict.ts';

test('reads plain, fenced and wrapped answers', () => {
  const want = { checked: true, label: 'clean', reason: 'ok' };
  assert.deepEqual(parseVerdict('{"label":"clean","reason":"ok"}'), want);
  assert.deepEqual(parseVerdict('```json\n{"label": "clean", "reason": "ok"}\n```'), want);
  assert.deepEqual(parseVerdict('Hier: {"label":"clean","reason":"ok"} Gruß'), want);
});

test('keeps bad labels and cuts long reasons', () => {
  const v = parseVerdict(JSON.stringify({ label: 'hate', reason: 'x'.repeat(300) }));
  assert.ok(v.checked && v.label === 'hate' && v.reason.length === 200);
});

test('anything else is unchecked, never clean', () => {
  for (const raw of ['', 'Das kann ich nicht bewerten.', '{"label":"nett"}', '{"reason":"ok"}', '{"label":"cle', '{kaputt}', '{"label":null}']) {
    assert.equal(parseVerdict(raw).checked, false, raw);
  }
});
