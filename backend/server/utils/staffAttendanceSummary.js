export const buildStaffAttendanceSummary = ({ logs, monthStart, today, isOffDay }) => {
  const logByDate = new Map((logs || []).map((log) => [log.attendanceDate, log]));
  const summary = {
    month: monthStart.slice(0, 7),
    schoolDays: 0,
    presentDays: 0,
    halfDays: 0,
    absentDays: 0,
    percentage: 0,
  };

  const start = new Date(`${monthStart}T00:00:00.000Z`);
  const end = new Date(`${today}T00:00:00.000Z`);
  for (const cursor = start; cursor <= end; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
    const date = cursor.toISOString().slice(0, 10);
    if (isOffDay(date)) continue;

    const entry = logByDate.get(date);
    if (!entry && date === today) continue;

    summary.schoolDays += 1;
    if (!entry || entry.status === 'absent') {
      summary.absentDays += 1;
    } else if (entry.status === 'half-day') {
      summary.halfDays += 1;
    } else if (entry.status === 'present' || entry.status === 'manual') {
      summary.presentDays += 1;
    } else {
      summary.absentDays += 1;
    }
  }

  summary.percentage = summary.schoolDays
    ? Number(
        (((summary.presentDays + summary.halfDays * 0.5) / summary.schoolDays) * 100).toFixed(1)
      )
    : 0;
  return summary;
};
