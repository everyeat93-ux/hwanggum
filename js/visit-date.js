/* Factory visit dates use the calendar in Seoul, regardless of device time zone. */
(function () {
  const seoulDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit'
  });

  function nextWeekday(now = new Date()) {
    const parts = Object.fromEntries(seoulDate.formatToParts(now).map(({ type, value }) => [type, value]));
    const date = new Date(Date.UTC(+parts.year, +parts.month - 1, +parts.day));
    do {
      date.setUTCDate(date.getUTCDate() + 1);
    } while (date.getUTCDay() === 0 || date.getUTCDay() === 6);
    return date.toISOString().slice(0, 10);
  }

  function allows(value, now = new Date()) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value + 'T00:00:00Z');
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
      && value >= nextWeekday(now) && date.getUTCDay() > 0 && date.getUTCDay() < 6;
  }

  const rules = { nextWeekday, allows };
  if (typeof module === 'object' && module.exports) module.exports = rules;
  else window.visitDateRules = rules;
})();
