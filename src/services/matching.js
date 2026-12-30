function normalizedClassCode(value) {
  return String(value ?? '').trim();
}

export function normalizeTimeRange(value) {
  const match = String(value ?? '').trim().match(/^(\d{1,2}):(\d{2})\s*[-–—]\s*(\d{1,2}):(\d{2})$/u);
  if (!match) return null;
  const [, startHourText, startMinuteText, endHourText, endMinuteText] = match;
  const startHour = Number(startHourText);
  const startMinute = Number(startMinuteText);
  const endHour = Number(endHourText);
  const endMinute = Number(endMinuteText);
  if ([startHour, endHour].some((hour) => hour > 23) || [startMinute, endMinute].some((minute) => minute > 59)) return null;
  if (endHour * 60 + endMinute <= startHour * 60 + startMinute) return null;
  return `${String(startHour).padStart(2, '0')}:${String(startMinute).padStart(2, '0')}-${String(endHour).padStart(2, '0')}:${String(endMinute).padStart(2, '0')}`;
}

function classShift(timeRange) {
  const normalized = normalizeTimeRange(timeRange);
  if (!normalized) return null;
  const [startHour, startMinute] = normalized.split('-')[0].split(':').map(Number);
  return startHour * 60 + startMinute < 12 * 60 ? 'morning' : 'afternoon';
}

export function matchClassResult({ classCode, classTimeSlots, erpResults }) {
  const expectedCode = normalizedClassCode(classCode);
  const expectedTimes = Array.isArray(classTimeSlots) ? classTimeSlots : [];
  const codeResults = (erpResults ?? []).filter((result) => normalizedClassCode(result.classCode) === expectedCode);
  if (!codeResults.length) return { status: 'NOT_FOUND', matches: [] };
  if (!expectedCode || expectedTimes.length === 0) return { status: 'AMBIGUOUS', matches: [] };

  const expectedShifts = expectedTimes.map(classShift);
  if (expectedShifts.some((shift) => shift === null) || new Set(expectedShifts).size !== expectedShifts.length) {
    return { status: 'AMBIGUOUS', matches: [] };
  }

  const matches = [];
  for (let index = 0; index < expectedTimes.length; index += 1) {
    const targetShift = expectedShifts[index];
    const candidates = codeResults.filter((result) => classShift(result.classTime) === targetShift);
    if (candidates.length > 1) return { status: 'AMBIGUOUS', matches: [] };
    if (candidates.length === 0) return { status: 'TIME_MISMATCH', matches: [] };
    matches.push({ ...candidates[0], classTime: expectedTimes[index] });
  }
  return { status: 'MATCHED', matches };
}

function shiftLabel(timeRange) {
  const normalized = normalizeTimeRange(timeRange);
  if (!normalized) throw new Error(`Invalid class time range: ${timeRange}`);
  const startHour = Number(normalized.slice(0, 2));
  return startHour < 12 ? 'Ca sáng' : 'Ca chiều';
}

export function formatClassInLinks(matches) {
  if (!Array.isArray(matches) || matches.length === 0) throw new Error('At least one matched ClassIn result is required.');
  return matches.map(({ classTime, url, status }) => {
    const value = url || status;
    if (!value) throw new Error(`No link or status is available for class time ${classTime}.`);
    return `${shiftLabel(classTime)} (${classTime}): ${value}`;
  }).join('\n');
}
