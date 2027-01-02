import test from 'node:test';
import assert from 'node:assert/strict';
import { parseClassRows } from '../src/sheets/reader.js';

test('preserves merged class codes across consecutive time-slot rows', () => {
  const records = parseClassRows([
    ['Mã lớp đào tạo', 'Giờ học'],
    ['TOAN.2026.2231', '08:30 - 12:00'],
    ['', '13:30 - 17:30'],
    ['MOET.2026.0509', '08:30 - 12:00\n13:30 - 17:30'],
  ]);
  assert.deepEqual(records, [
    { rowNumber: 2, classCode: 'TOAN.2026.2231', classTimeSlots: ['08:30 - 12:00', '13:30 - 17:30'] },
    { rowNumber: 4, classCode: 'MOET.2026.0509', classTimeSlots: ['08:30 - 12:00', '13:30 - 17:30'] },
  ]);
});

test('resets class group at blank separator row so trailing notes do not attach', () => {
  const records = parseClassRows([
    ['Mã lớp đào tạo', 'Giờ học'],
    ['TOAN.2026.2231', '08:30 - 12:00'],
    ['', ''],
    ['', 'Ghi chú cuối bảng'],
  ]);
  assert.deepEqual(records, [
    { rowNumber: 2, classCode: 'TOAN.2026.2231', classTimeSlots: ['08:30 - 12:00'] },
  ]);
});
