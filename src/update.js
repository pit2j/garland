// Логика проверки обновлений (без браузерных API, проверяется тестами).

// Записи истории версий, которые новее from и не новее to; новые сверху.
export function notesBetween(history, from, to) {
  return (history || []).filter((h) => h.v > from && h.v <= to).sort((a, b) => b.v - a.v);
}

// Номер версии из названия релиза вида «Светляк v9»; 0, если не нашли.
export function parseApkVersion(name) {
  const m = /v(\d+)/.exec(name || '');
  return m ? +m[1] : 0;
}
