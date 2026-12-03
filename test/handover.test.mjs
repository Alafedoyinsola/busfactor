// Unit tests for the pure handover helpers (ADF conversion, task parsing, area matching).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adfToText, parseTaskList, summariseText, textToAdf } from '../src/jira/adf.js';
import { findArea } from '../src/engine/scoring.js';

test('findArea matches display names, raw keys, ids and partial names', () => {
  const areas = [
    { id: 'label:auth-sso', key: 'auth-sso', name: 'Auth SSO' },
    { id: 'label:payments', key: 'payments', name: 'Payments' },
    { id: 'component:Data export', key: 'Data export', name: 'Data export' },
  ];
  assert.equal(findArea(areas, 'auth sso').key, 'auth-sso');
  assert.equal(findArea(areas, 'AUTH-SSO').key, 'auth-sso');
  assert.equal(findArea(areas, 'label:payments').key, 'payments');
  assert.equal(findArea(areas, 'the payments area').key, 'payments');
  assert.equal(findArea(areas, 'data_export').key, 'Data export');
  assert.equal(findArea(areas, 'billing'), null);
  assert.equal(findArea(areas, ''), null);
});

test('textToAdf builds headings, lists, bold and paragraphs', () => {
  const doc = textToAdf('## Overview\nPayments run through **Stripe**.\n\n- Rotate keys\n- Check webhooks\n\n1. First\n2. Second');
  assert.equal(doc.type, 'doc');
  const types = doc.content.map((n) => n.type);
  assert.deepEqual(types, ['heading', 'paragraph', 'bulletList', 'orderedList']);
  assert.equal(doc.content[0].attrs.level, 3); // "##" -> level 3 (level 1-2 is reserved for the issue title look)
  const bold = doc.content[1].content.find((n) => n.marks);
  assert.equal(bold.text, 'Stripe');
  assert.equal(doc.content[2].content.length, 2);
});

test('textToAdf never produces empty text nodes and handles empty input', () => {
  const doc = textToAdf('');
  assert.equal(doc.content.length, 1);
  const walk = (n) => (n.type === 'text' ? [n] : (n.content || []).flatMap(walk));
  assert.ok(walk(textToAdf('**a** b **c**')).every((n) => n.text.length > 0));
});

test('adfToText round-trips readable text', () => {
  const text = adfToText(textToAdf('# Title\nLine one\n\n- item'));
  assert.match(text, /Title/);
  assert.match(text, /Line one/);
  assert.match(text, /item/);
});

test('summariseText collapses whitespace and truncates', () => {
  assert.equal(summariseText('  a \n\n b  '), 'a b');
  assert.equal(summariseText('x'.repeat(10), 5), 'xxxx…');
});

test('parseTaskList strips bullets and numbering and caps the count', () => {
  assert.deepEqual(parseTaskList('- Pair with Emma\n2. Shadow reconciliation\n\n* Read runbook'), [
    'Pair with Emma',
    'Shadow reconciliation',
    'Read runbook',
  ]);
  assert.equal(parseTaskList(Array.from({ length: 20 }, (_, i) => `t${i}`).join('\n')).length, 10);
});
