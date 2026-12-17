(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ProcessosCore = api;
})(typeof self !== 'undefined' ? self : globalThis, function () {
  'use strict';

  const pad = (n) => String(n).padStart(2, '0');
  const digits = (v) => String(v || '').replace(/\D/g, '');
  const normalizeText = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

  function uid(prefix = 'id') {
    const rand = Math.random().toString(36).slice(2, 10);
    return `${prefix}_${Date.now().toString(36)}_${rand}`;
  }

  function hashString(str) {
    let h1 = 0x811c9dc5;
    let h2 = 0x01000193;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
      h1 ^= s.charCodeAt(i);
      h1 = Math.imul(h1, 0x01000193) >>> 0;
      h2 = Math.imul(h2 ^ s.charCodeAt(i), 0x85ebca6b) >>> 0;
    }
    return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
  }

  function parseISODate(value) {
    if (!value) return null;
    const m = String(value).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  function toISODate(date) {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
    return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
  }
  function addDays(date, n) {
    const d = new Date(date.getTime());
    d.setUTCDate(d.getUTCDate() + n);
    return d;
  }
  function formatDateBR(value) {
    const d = typeof value === 'string' ? parseISODate(value) : value;
    if (!d) return '—';
    return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
  }

  function easterSunday(year) {
    const a = year % 19, b = Math.floor(year / 100), c = year % 100;
    const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31);
    const day = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(Date.UTC(year, month - 1, day, 12));
  }

  function nationalHolidays(year) {
    const fixed = [
      ['01-01', 'Confraternização Universal'], ['04-21', 'Tiradentes'],
      ['05-01', 'Dia do Trabalhador'], ['09-07', 'Independência do Brasil'],
      ['10-12', 'Nossa Senhora Aparecida'], ['11-02', 'Finados'],
      ['11-15', 'Proclamação da República'], ['11-20', 'Consciência Negra'],
      ['12-25', 'Natal']
    ].map(([md, name]) => ({ date: `${year}-${md}`, name, scope: 'nacional' }));
    const easter = easterSunday(year);
    const movable = [
      [-48, 'Carnaval (segunda-feira)'], [-47, 'Carnaval (terça-feira)'],
      [-2, 'Sexta-feira Santa'], [60, 'Corpus Christi']
    ].map(([offset, name]) => ({ date: toISODate(addDays(easter, offset)), name, scope: 'forense usual' }));
    return [...fixed, ...movable];
  }

  const REGIMES = {
    cpc: { label: 'CPC — processo civil', countType: 'business', recess: true },
    clt: { label: 'CLT — processo do trabalho', countType: 'business', recess: true },
    juizado: { label: 'Juizado Especial', countType: 'business', recess: true },
    cpp: { label: 'CPP — processo penal', countType: 'calendar', recess: true },
    material: { label: 'Prazo material', countType: 'calendar', recess: false },
    outro: { label: 'Outro / personalizado', countType: 'business', recess: false }
  };

  function isRecess(date) {
    const md = `${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
    return md >= '12-20' || md <= '01-20';
  }

  function buildHolidayMap(years, localHolidays = [], workingExceptions = []) {
    const map = new Map();
    years.forEach((year) => nationalHolidays(year).forEach((h) => map.set(h.date, h)));
    (localHolidays || []).forEach((h) => {
      if (h && h.date) map.set(h.date, { date: h.date, name: h.name || 'Feriado/suspensão local', scope: h.scope || 'local' });
    });
    (workingExceptions || []).forEach((date) => map.delete(date));
    return map;
  }

  function dayInfo(date, options, holidayMap) {
    const iso = toISODate(date);
    const dow = date.getUTCDay();
    const reasons = [];
    if (dow === 0) reasons.push('domingo');
    if (dow === 6) reasons.push('sábado');
    if (holidayMap.has(iso)) reasons.push(`${holidayMap.get(iso).name} (${holidayMap.get(iso).scope})`);
    if (options.recess && isRecess(date)) reasons.push('recesso forense 20/12–20/01');
    return { date: iso, business: reasons.length === 0, reasons };
  }

  function nextBusinessDay(date, options, holidayMap, includeCurrent = false) {
    let d = includeCurrent ? date : addDays(date, 1);
    let guard = 0;
    while (!dayInfo(d, options, holidayMap).business && guard++ < 500) d = addDays(d, 1);
    return d;
  }

  function subtractBusinessDays(date, amount, options, holidayMap) {
    let d = date;
    let remaining = Math.max(0, Number(amount) || 0);
    let guard = 0;
    while (remaining > 0 && guard++ < 500) {
      d = addDays(d, -1);
      if (dayInfo(d, options, holidayMap).business) remaining--;
    }
    return d;
  }

  function calculateDeadline(input = {}) {
    const regimeKey = REGIMES[input.regime] ? input.regime : 'cpc';
    const regime = REGIMES[regimeKey];
    const countType = input.countType || regime.countType;
    const recess = typeof input.recess === 'boolean' ? input.recess : regime.recess;
    const amount = Math.max(0, parseInt(input.amount, 10) || 0);
    const startEvent = input.startEvent || 'disponibilizacao';
    const eventDate = parseISODate(input.eventDate);
    const warnings = [];
    if (!eventDate) return { ok: false, warnings: ['Informe uma data inicial válida.'], memory: [] };
    if (!amount) warnings.push('Quantidade de dias não informada ou igual a zero.');
    if (!input.hasLocalCalendar) warnings.push('Calendário local da comarca/tribunal não confirmado: feriados municipais e suspensões podem deslocar o vencimento.');
    if (regimeKey === 'cpp' && recess) warnings.push('No CPP há exceções ao recesso; confirme se o caso se enquadra em alguma delas.');
    if (input.ambiguous) warnings.push('Prazo marcado como ambíguo: confirme a providência e a quantidade antes de confiar na data fatal.');

    const years = [eventDate.getUTCFullYear() - 1, eventDate.getUTCFullYear(), eventDate.getUTCFullYear() + 1, eventDate.getUTCFullYear() + 2];
    const holidayMap = buildHolidayMap(years, input.localHolidays || [], input.workingExceptions || []);
    const options = { recess };
    let publicationDate = null;
    let firstDay = null;

    if (startEvent === 'disponibilizacao') {
      publicationDate = nextBusinessDay(eventDate, options, holidayMap, false);
      firstDay = nextBusinessDay(publicationDate, options, holidayMap, false);
    } else if (startEvent === 'publicacao') {
      publicationDate = eventDate;
      firstDay = nextBusinessDay(publicationDate, options, holidayMap, false);
    } else if (startEvent === 'intimacao_pessoal') {
      publicationDate = eventDate;
      firstDay = nextBusinessDay(eventDate, options, holidayMap, false);
    } else if (startEvent === 'primeiro_dia') {
      firstDay = countType === 'business' ? nextBusinessDay(eventDate, options, holidayMap, true) : eventDate;
      publicationDate = addDays(firstDay, -1);
    } else {
      publicationDate = eventDate;
      firstDay = nextBusinessDay(eventDate, options, holidayMap, false);
    }

    const memory = [];
    let counted = 0;
    let cursor = firstDay;
    let dueDate = firstDay;
    let guard = 0;
    while (counted < amount && guard++ < 3000) {
      const info = dayInfo(cursor, options, holidayMap);
      const counts = countType === 'business' ? info.business : !(recess && isRecess(cursor));
      if (counts) counted++;
      memory.push({
        date: info.date,
        weekday: ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'][cursor.getUTCDay()],
        counted: counts,
        count: counts ? counted : null,
        reason: counts ? (countType === 'business' ? 'dia útil contado' : 'dia corrido contado') : info.reasons.join('; ')
      });
      dueDate = cursor;
      if (counted < amount) cursor = addDays(cursor, 1);
    }
    if (countType === 'calendar' && input.extendDueToBusiness !== false) {
      const adjusted = nextBusinessDay(dueDate, options, holidayMap, true);
      if (toISODate(adjusted) !== toISODate(dueDate)) {
        warnings.push('Vencimento em dia não útil prorrogado para o próximo dia útil.');
        dueDate = adjusted;
      }
    }
    const internalDays = Math.max(0, parseInt(input.internalDays, 10) || 0);
    const internalDate = subtractBusinessDays(dueDate, internalDays, options, holidayMap);
    return {
      ok: amount > 0,
      regime: regimeKey,
      regimeLabel: regime.label,
      countType,
      recess,
      amount,
      eventDate: toISODate(eventDate),
      publicationDate: publicationDate ? toISODate(publicationDate) : '',
      firstDay: toISODate(firstDay),
      dueDate: toISODate(dueDate),
      internalDate: toISODate(internalDate),
      internalDays,
      warnings,
      memory
    };
  }

  function formatCNJ(value) {
    const d = digits(value);
    if (d.length !== 20) return String(value || '').trim();
    return `${d.slice(0, 7)}-${d.slice(7, 9)}.${d.slice(9, 13)}.${d.slice(13, 14)}.${d.slice(14, 16)}.${d.slice(16)}`;
  }
  function extractCNJ(text) {
    const m = String(text || '').match(/\b\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}\b|\b\d{20}\b/);
    return m ? formatCNJ(m[0]) : '';
  }

  const NUMBER_WORDS = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, 'três': 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, quinze: 15, vinte: 20, trinta: 30, quarenta: 40, sessenta: 60 };
  function extractDeadline(text) {
    const raw = String(text || '');
    const patterns = [
      /prazo\s+(?:comum\s+)?de\s+(\d{1,3})\s*(?:\([^)]*\)\s*)?(dias?\s+úteis|dias?\s+corridos|dias?)/i,
      /(?:em|no prazo de|dentro de)\s+(\d{1,3})\s*(?:\([^)]*\)\s*)?(dias?\s+úteis|dias?\s+corridos|dias?)/i,
      /(\d{1,3})\s*(?:\([^)]*\)\s*)?(dias?\s+úteis|dias?\s+corridos)\b/i,
      /prazo\s+(?:comum\s+)?de\s+(um|uma|dois|duas|tr[eê]s|quatro|cinco|seis|sete|oito|nove|dez|quinze|vinte|trinta|quarenta|sessenta)\s+(dias?\s+úteis|dias?\s+corridos|dias?)/i
    ];
    for (const pattern of patterns) {
      const m = raw.match(pattern);
      if (m) {
        const amount = /^\d+$/.test(m[1]) ? parseInt(m[1], 10) : NUMBER_WORDS[normalizeText(m[1])] || NUMBER_WORDS[m[1].toLowerCase()];
        if (amount) return { amount, unit: normalizeText(m[2]).includes('uteis') ? 'business' : (normalizeText(m[2]).includes('corridos') ? 'calendar' : ''), excerpt: m[0] };
      }
    }
    return null;
  }

  function publicationFingerprint(pub) {
    return hashString([digits(pub.caseNumber), pub.availabilityDate || pub.date || '', normalizeText(pub.text).slice(0, 4000)].join('|'));
  }
  function dedupePublications(list) {
    const seen = new Map();
    (list || []).forEach((pub) => {
      const key = pub.fingerprint || publicationFingerprint(pub);
      if (!seen.has(key)) seen.set(key, { ...pub, fingerprint: key });
    });
    return [...seen.values()];
  }
  function findCaseByCNJ(cases, cnj) {
    const target = digits(cnj);
    if (!target) return null;
    return (cases || []).find((c) => digits(c.number) === target) || null;
  }

  function tribunalAliasFromCNJ(cnj) {
    const d = digits(cnj);
    if (d.length !== 20) return '';
    const j = d[13], tr = d.slice(14, 16);
    if (j === '4') return `trf${parseInt(tr, 10)}`;
    if (j === '5') return tr === '00' ? 'tst' : `trt${parseInt(tr, 10)}`;
    if (j === '3') return 'stj';
    if (j === '2') return 'tse';
    if (j === '1') return 'stm';
    if (j === '8') {
      const states = { '01': 'tjac', '02': 'tjal', '03': 'tjap', '04': 'tjam', '05': 'tjba', '06': 'tjce', '07': 'tjdft', '08': 'tjes', '09': 'tjgo', '10': 'tjma', '11': 'tjmt', '12': 'tjms', '13': 'tjmg', '14': 'tjpa', '15': 'tjpb', '16': 'tjpr', '17': 'tjpe', '18': 'tjpi', '19': 'tjrj', '20': 'tjrn', '21': 'tjrs', '22': 'tjro', '23': 'tjrr', '24': 'tjsc', '25': 'tjse', '26': 'tjsp', '27': 'tjto' };
      return states[tr] || '';
    }
    return '';
  }

  function escapeICS(value) {
    return String(value || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
  }
  function icsDateTime(value) {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  }
  function buildICS(events, calendarName = 'Gerenciador de Processos') {
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Gerenciador de Processos//PT-BR//', `X-WR-CALNAME:${escapeICS(calendarName)}`];
    (events || []).forEach((ev) => {
      const start = ev.start || ev.dateTime || ev.date;
      const end = ev.end || (start ? new Date(new Date(start).getTime() + 60 * 60 * 1000).toISOString() : '');
      if (!start) return;
      lines.push('BEGIN:VEVENT', `UID:${escapeICS(ev.uid || ev.id || uid('ics'))}@gerenciador-processos`, `DTSTAMP:${icsDateTime(new Date().toISOString())}`, `DTSTART:${icsDateTime(start)}`, `DTEND:${icsDateTime(end)}`, `SUMMARY:${escapeICS(ev.title || 'Compromisso')}`);
      if (ev.location) lines.push(`LOCATION:${escapeICS(ev.location)}`);
      if (ev.description) lines.push(`DESCRIPTION:${escapeICS(ev.description)}`);
      lines.push('END:VEVENT');
    });
    lines.push('END:VCALENDAR');
    return lines.join('\r\n') + '\r\n';
  }
  function parseICS(text) {
    const unfolded = String(text || '').replace(/\r?\n[ \t]/g, '');
    const blocks = unfolded.match(/BEGIN:VEVENT[\s\S]*?END:VEVENT/g) || [];
    const unescape = (v) => String(v || '').replace(/\\n/gi, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\');
    const parseDate = (v) => {
      const raw = String(v || '').trim();
      let m = raw.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/);
      if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])).toISOString();
      m = raw.match(/^(\d{4})(\d{2})(\d{2})$/);
      if (m) return `${m[1]}-${m[2]}-${m[3]}T12:00:00.000Z`;
      const d = new Date(raw);
      return Number.isNaN(d.getTime()) ? '' : d.toISOString();
    };
    return blocks.map((block) => {
      const get = (name) => {
        const m = block.match(new RegExp(`^${name}(?:;[^:]*)?:(.*)$`, 'mi'));
        return m ? unescape(m[1].trim()) : '';
      };
      return { id: uid('event'), title: get('SUMMARY') || 'Evento importado', start: parseDate(get('DTSTART')), end: parseDate(get('DTEND')), location: get('LOCATION'), description: get('DESCRIPTION'), source: 'ICS importado', externalId: get('UID') };
    }).filter((ev) => ev.start);
  }

  function toCSV(rows, columns) {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    return [columns.map((c) => esc(c.label)).join(';'), ...(rows || []).map((row) => columns.map((c) => esc(typeof c.value === 'function' ? c.value(row) : row[c.key])).join(';'))].join('\n');
  }
  function parseCSV(text) {
    const rows = [];
    let row = [], cell = '', quoted = false;
    const s = String(text || '').replace(/^\uFEFF/, '');
    for (let i = 0; i < s.length; i++) {
      const ch = s[i], next = s[i + 1];
      if (quoted && ch === '"' && next === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = !quoted;
      else if (!quoted && (ch === ';' || ch === ',')) { row.push(cell.trim()); cell = ''; }
      else if (!quoted && (ch === '\n' || ch === '\r')) {
        if (ch === '\r' && next === '\n') i++;
        row.push(cell.trim()); cell = '';
        if (row.some(Boolean)) rows.push(row);
        row = [];
      } else cell += ch;
    }
    row.push(cell.trim());
    if (row.some(Boolean)) rows.push(row);
    if (!rows.length) return [];
    const headers = rows[0].map((h) => normalizeText(h).replace(/\s+/g, '_'));
    return rows.slice(1).map((values) => Object.fromEntries(headers.map((h, i) => [h, values[i] || ''])));
  }

  function validateBackup(data) {
    if (!data || typeof data !== 'object') return { ok: false, error: 'Arquivo inválido.' };
    const state = data.state || data;
    const collections = ['cases', 'clients', 'deadlines', 'events', 'tasks', 'publications', 'movements', 'documents', 'financial', 'jurisdictions'];
    if (!collections.some((key) => Array.isArray(state[key]))) return { ok: false, error: 'Backup sem coleções reconhecidas.' };
    return { ok: true, state };
  }

  return { uid, hashString, digits, normalizeText, parseISODate, toISODate, addDays, formatDateBR, nationalHolidays, REGIMES, calculateDeadline, formatCNJ, extractCNJ, extractDeadline, publicationFingerprint, dedupePublications, findCaseByCNJ, tribunalAliasFromCNJ, buildICS, parseICS, toCSV, parseCSV, validateBackup };
});
