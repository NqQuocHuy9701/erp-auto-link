import test from 'node:test';
import assert from 'node:assert/strict';
import { containsOnlyEndedShiftStatuses } from '../src/sheets/writer.js';

test('identifies cells containing only end-of-class messages', () => {
  assert.equal(containsOnlyEndedShiftStatuses('Ca sáng (08:30 - 12:00): Buổi học đã kết thúc\nCa chiều (13:30 - 17:30): Buổi học đã kết thúc'), true);
  assert.equal(containsOnlyEndedShiftStatuses('Ca sáng (08:30 - 12:00): Buổi học đã kết thúc'), true);
  assert.equal(containsOnlyEndedShiftStatuses('Ca sáng (08:30 - 12:00): Buổi học đã kết thúc\u200B'), true);
});

test('does not clear cells that contain an actual ClassIn link or other text', () => {
  assert.equal(containsOnlyEndedShiftStatuses('Ca sáng (08:30 - 12:00): Buổi học đã kết thúc\nCa chiều (13:30 - 17:30): classin://www.eeo.cn/enterclass?classId=123'), false);
  assert.equal(containsOnlyEndedShiftStatuses(''), false);
  assert.equal(containsOnlyEndedShiftStatuses('manual note'), false);
});
