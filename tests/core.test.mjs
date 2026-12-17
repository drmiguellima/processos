import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require('../js/core.js');

test('prazo CPC a partir da disponibilização respeita publicação, primeiro dia e recesso', () => {
  const result = C.calculateDeadline({ regime: 'cpc', startEvent: 'disponibilizacao', eventDate: '2026-12-16', amount: 15, internalDays: 2, hasLocalCalendar: true });
  assert.equal(result.publicationDate, '2026-12-17');
  assert.equal(result.firstDay, '2026-12-18');
  assert.equal(result.dueDate, '2027-02-11'); // inclui Carnaval forense de 08–09/02/2027
  assert.equal(result.internalDate, '2027-02-05');
  assert.equal(result.memory.filter((d) => d.counted).length, 15);
});

test('feriado local desloca vencimento em dias úteis', () => {
  const base = C.calculateDeadline({ regime: 'cpc', startEvent: 'publicacao', eventDate: '2026-03-02', amount: 5, hasLocalCalendar: true });
  const local = C.calculateDeadline({ regime: 'cpc', startEvent: 'publicacao', eventDate: '2026-03-02', amount: 5, hasLocalCalendar: true, localHolidays: [{ date: '2026-03-06', name: 'Feriado municipal' }] });
  assert.equal(base.dueDate, '2026-03-09');
  assert.equal(local.dueDate, '2026-03-10');
});

test('CPP conta dias corridos e prorroga vencimento não útil', () => {
  const result = C.calculateDeadline({ regime: 'cpp', startEvent: 'intimacao_pessoal', eventDate: '2026-03-06', amount: 2, recess: false, hasLocalCalendar: true });
  assert.equal(result.countType, 'calendar');
  assert.equal(result.firstDay, '2026-03-09');
  assert.equal(result.dueDate, '2026-03-10');
});

test('extrai CNJ e prazo expresso da publicação', () => {
  const text = 'Intime-se no processo 0801234-56.2026.8.10.0054 para, no prazo de 15 (quinze) dias úteis, apresentar manifestação.';
  assert.equal(C.extractCNJ(text), '0801234-56.2026.8.10.0054');
  assert.deepEqual(C.extractDeadline(text), { amount: 15, unit: 'business', excerpt: 'prazo de 15 (quinze) dias úteis' });
});

test('deduplica publicações e localiza processo pelo CNJ', () => {
  const pub = { caseNumber: '0801234-56.2026.8.10.0054', availabilityDate: '2026-12-16', text: 'Mesmo texto' };
  assert.equal(C.dedupePublications([pub, { ...pub }]).length, 1);
  assert.equal(C.findCaseByCNJ([{ id: '1', number: '08012345620268100054' }], pub.caseNumber).id, '1');
});

test('alias DataJud é derivado do segmento do CNJ', () => {
  assert.equal(C.tribunalAliasFromCNJ('0801234-56.2026.8.10.0054'), 'tjma');
  assert.equal(C.tribunalAliasFromCNJ('0001234-56.2026.4.01.0000'), 'trf1');
  assert.equal(C.tribunalAliasFromCNJ('0001234-56.2026.5.16.0000'), 'trt16');
});

test('ICS gera e importa eventos', () => {
  const ics = C.buildICS([{ id: 'ev1', title: 'Audiência, sala 2', start: '2027-04-29T14:00:00.000Z', end: '2027-04-29T15:00:00.000Z', location: 'Videoconferência' }]);
  const parsed = C.parseICS(ics);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].title, 'Audiência, sala 2');
  assert.equal(parsed[0].start, '2027-04-29T14:00:00.000Z');
});

test('CSV e backup são validados', () => {
  const csv = C.toCSV([{ number: '123', title: 'A; B' }], [{ label: 'numero', key: 'number' }, { label: 'titulo', key: 'title' }]);
  assert.deepEqual(C.parseCSV(csv), [{ numero: '123', titulo: 'A; B' }]);
  assert.equal(C.validateBackup({ state: { cases: [], clients: [] } }).ok, true);
  assert.equal(C.validateBackup({ nope: true }).ok, false);
});
