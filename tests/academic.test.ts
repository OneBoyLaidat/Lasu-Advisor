import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDefaultLevel,
  formatEntryMode,
  getAcademicSessions,
  getCurrentAcademicSession,
} from '../lib/academic';

test('includes 2026/2027 as the latest academic session in descending order', () => {
  const sessions = getAcademicSessions(new Date('2026-12-04T12:00:00Z'));
  assert.equal(getCurrentAcademicSession(new Date('2026-12-04T12:00:00Z')), '2026/2027');
  assert.equal(sessions[0], '2026/2027');
  assert.ok(sessions.includes('2025/2026'));
  assert.ok(sessions.includes('2019/2020'));
});

test('places Direct Entry (DE) students at 200 Level for the 2026/2027 admission session', () => {
  const ref = new Date('2026-12-04T12:00:00Z');
  assert.equal(computeDefaultLevel('2026/2027', 'direct_entry', ref), '200');
  assert.equal(computeDefaultLevel('2026/2027', 'utme', ref), '100');
  assert.equal(computeDefaultLevel('2025/2026', 'direct_entry', ref), '300');
  assert.equal(computeDefaultLevel('2025/2026', 'utme', ref), '200');
});

test('formats entry mode labels clearly', () => {
  assert.equal(formatEntryMode('direct_entry'), 'Direct Entry (DE)');
  assert.equal(formatEntryMode('utme'), 'UTME');
  assert.equal(formatEntryMode(null), 'UTME');
});
