import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeMatric, studentAuthEmail } from '../lib/identity';

test('normalizes a matriculation number without changing its identity', () => {
  assert.equal(normalizeMatric(' csc/26/ 0001 '), 'CSC/26/0001');
});

test('builds an internal student credential without accepting a user email', () => {
  assert.equal(studentAuthEmail('CSC/26/0001'), 'CSC-2F26-2F0001@students.lasu.local');
});
