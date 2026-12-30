import test from 'node:test';
import assert from 'node:assert/strict';
import { formatClassInLinks, matchClassResult, normalizeTimeRange } from '../src/services/matching.js';

const classCode = 'TOAN.2026.2231';
const classTimeSlots = ['08:30 - 12:00', '13:30 - 17:30'];
const erpResults = [
  { classCode, classTime: '08:30 - 12:00', url: 'https://classin.example/morning' },
  { classCode, classTime: '13:30 - 17:30', url: 'https://classin.example/afternoon' },
];

test('normalizes display spacing and dash while preserving exact time bounds', () => {
  assert.equal(normalizeTimeRange('8:30–12:00'), '08:30-12:00');
  assert.equal(normalizeTimeRange('08:30 - 12:01'), '08:30-12:01');
  assert.equal(normalizeTimeRange('08:30 - 12:60'), null);
});

test('matches both distinct shifts for the exact class code', () => {
  const result = matchClassResult({ classCode, classTimeSlots, erpResults });
  assert.equal(result.status, 'MATCHED');
  assert.deepEqual(result.matches.map(({ url }) => url), erpResults.map(({ url }) => url));
});

test('matches a shift when ERP and Sheet differ only in the end time', () => {
  const result = matchClassResult({
    classCode: 'MOET.2026.0509',
    classTimeSlots: ['08:30 - 12:00', '13:30 - 17:30'],
    erpResults: [
      { classCode: 'MOET.2026.0509', classTime: '08:30 - 12:30', url: 'https://classin.example/moet-morning' },
      { classCode: 'MOET.2026.0509', classTime: '13:30 - 17:30', url: 'https://classin.example/moet-afternoon' },
    ],
  });
  assert.equal(result.status, 'MATCHED');
  assert.deepEqual(result.matches.map(({ url }) => url), [
    'https://classin.example/moet-morning',
    'https://classin.example/moet-afternoon',
  ]);
});

test('returns NOT_FOUND when the class code does not exist', () => {
  assert.equal(matchClassResult({ classCode: 'MISSING', classTimeSlots, erpResults }).status, 'NOT_FOUND');
});

test('returns TIME_MISMATCH if one expected shift is absent', () => {
  assert.equal(matchClassResult({ classCode, classTimeSlots, erpResults: erpResults.slice(0, 1) }).status, 'TIME_MISMATCH');
});

test('returns AMBIGUOUS when a class has duplicate ERP rows in the same shift', () => {
  const duplicate = [...erpResults, { ...erpResults[0], url: 'https://classin.example/duplicate' }];
  assert.equal(matchClassResult({ classCode, classTimeSlots, erpResults: duplicate }).status, 'AMBIGUOUS');
});

test('formats two links on separate labeled lines', () => {
  const text = formatClassInLinks(erpResults);
  assert.equal(text, 'Ca sáng (08:30 - 12:00): https://classin.example/morning\nCa chiều (13:30 - 17:30): https://classin.example/afternoon');
});

test('records an ended morning shift beside the available afternoon link', () => {
  const text = formatClassInLinks([
    { classTime: '08:30 - 12:00', status: 'Buổi học đã kết thúc' },
    { classTime: '13:30 - 17:30', url: 'https://classin.example/afternoon' },
  ]);
  assert.equal(text, 'Ca sáng (08:30 - 12:00): Buổi học đã kết thúc\nCa chiều (13:30 - 17:30): https://classin.example/afternoon');
});
