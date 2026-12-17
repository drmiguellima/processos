(() => {
  'use strict';
  const C = window.ProcessosCore;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const todayISO = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const nowLocalInput = (iso) => {
    const d = iso ? new Date(iso) : new Date();
    if (Number.isNaN(d.getTime())) return '';
    const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 16);
  };
  const money = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const dateBR = (v) => C.formatDateBR(String(v || '').slice(0, 10));
  const dateTimeBR = (v) => {
    if (!v) return '—';
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
  };

  const COLLECTIONS = ['cases', 'clients', 'deadlines', 'events', 'tasks', 'publications', 'movements', 'documents', 'financial', 'jurisdictions', 'syncRuns'];
  const defaultState = () => ({
    version: 1,
    profile: { name: 'Miguel Anailton Lima da Silva', oabNumber: '28280', oabUf: 'MA', email: '', phone: '', city: '', state: 'MA' },
    settings: { djenDays: 30, searchByName: true, datajudKey: '', googleClientId: '', googleCalendarId: 'primary', pinSalt: '', pinHash: '', lastBackupAt: '' },
    cases: [], clients: [], deadlines: [], events: [], tasks: [], publications: [], movements: [], documents: [], financial: [], jurisdictions: [], syncRuns: []
  });
  let state = defaultState();
  let currentView = 'today';
  let filters = { caseSearch: '', caseStatus: '', caseTribunal: '', pubSearch: '', financeStatus: '' };
  let deferredInstall = null;
  let googleToken = '';
  let googleTokenClient = null;

  const DB_NAME = 'gerenciador-processos-independente';
  const DB_STORE = 'kv';
  const STATE_KEY = 'state-v1';
  function idbOpen() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(DB_STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function storageGet() {
    if ('indexedDB' in window) {
      const db = await idbOpen();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(DB_STORE, 'readonly');
        const req = tx.objectStore(DB_STORE).get(STATE_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
    }
    const raw = localStorage.getItem(DB_NAME);
    return raw ? JSON.parse(raw) : null;
  }
  async function storageSet(value) {
    if ('indexedDB' in window) {
      const db = await idbOpen();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).put(value, STATE_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    }
    localStorage.setItem(DB_NAME, JSON.stringify(value));
  }
  function mergeState(saved) {
    const base = defaultState();
    if (!saved || typeof saved !== 'object') return base;
    const merged = { ...base, ...saved, profile: { ...base.profile, ...(saved.profile || {}) }, settings: { ...base.settings, ...(saved.settings || {}) } };
    COLLECTIONS.forEach((key) => { if (!Array.isArray(merged[key])) merged[key] = []; });
    return merged;
  }
  async function save(message) {
    await storageSet(state);
    if (message) toast(message);
  }
  function toast(message) {
    const el = $('#toast');
    el.textContent = message;
    el.classList.remove('hidden');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => el.classList.add('hidden'), 4200);
  }

  const NAV = [
    ['today', '⌂', 'Hoje'], ['cases', '⚖', 'Processos'], ['clients', '◉', 'Clientes e partes'],
    ['deadlines', '◷', 'Prazos'], ['agenda', '▦', 'Agenda e audiências'], ['tasks', '✓', 'Tarefas'],
    ['publications', '✉', 'Publicações'], ['movements', '↻', 'Movimentações'], ['documents', '▤', 'Documentos'],
    ['financial', 'R$', 'Financeiro'], ['jurisdictions', '⌖', 'Calendários locais'], ['reports', '▥', 'Relatórios'],
    ['settings', '⚙', 'Configurações']
  ];
  const TITLES = Object.fromEntries(NAV.map(([id, , label]) => [id, label]));

  function caseLabel(id) {
    const item = state.cases.find((c) => c.id === id);
    return item ? `${item.number || 'Sem número'}${item.title ? ` — ${item.title}` : ''}` : 'Sem processo vinculado';
  }
  function clientLabel(id) {
    const item = state.clients.find((c) => c.id === id);
    return item ? item.name : 'Sem cliente vinculado';
  }
  function jurisdictionLabel(id) {
    const item = state.jurisdictions.find((j) => j.id === id);
    return item ? item.name : 'Sem calendário local';
  }
  function badge(text, kind = '') { return `<span class="badge ${kind}">${esc(text)}</span>`; }
  function empty(text) { return `<div class="empty"><strong>Nada por aqui ainda.</strong><br>${esc(text)}</div>`; }
  function itemActions(collection, id, extra = '') {
    return `<div class="actions">${extra}<button class="button small ghost" data-edit="${collection}:${id}">Editar</button><button class="button small danger" data-delete="${collection}:${id}">Excluir</button></div>`;
  }

  function renderNav() {
    $('#mainNav').innerHTML = NAV.map(([id, icon, label]) => `<button class="nav-item ${currentView === id ? 'active' : ''}" data-view="${id}"><span class="nav-icon">${icon}</span>${label}</button>`).join('');
    $('#pageTitle').textContent = TITLES[currentView] || 'Gerenciador de Processos';
    $('#pageEyebrow').textContent = `${state.profile.name} • OAB/${state.profile.oabUf} ${state.profile.oabNumber}`;
  }
  function setView(view) {
    currentView = view;
    render();
    $('#view').focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'smooth' });
    closeSidebar();
  }
  function closeSidebar() { $('.sidebar').classList.remove('open'); $('#scrim').classList.add('hidden'); }

  function upcomingDeadlines(days = 30) {
    const limit = new Date(); limit.setDate(limit.getDate() + days);
    return state.deadlines.filter((d) => d.status !== 'cumprido' && d.dueDate && new Date(`${d.dueDate}T23:59:59`) <= limit)
      .sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)));
  }
  function renderToday() {
    const overdue = state.deadlines.filter((d) => d.status !== 'cumprido' && d.dueDate && d.dueDate < todayISO());
    const next7 = upcomingDeadlines(7).filter((d) => d.dueDate >= todayISO());
    const events = state.events.filter((e) => e.start && new Date(e.start) >= new Date()).sort((a, b) => new Date(a.start) - new Date(b.start)).slice(0, 6);
    const tasks = state.tasks.filter((t) => t.status !== 'concluída').sort((a, b) => String(a.dueDate || '9999').localeCompare(String(b.dueDate || '9999'))).slice(0, 6);
    const unread = state.publications.filter((p) => !p.read).length;
    const lastSync = state.syncRuns[0];
    return `
      <section class="card hero"><p class="eyebrow" style="color:var(--gold2)">Painel do dia • ${new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })}</p>
      <h2>${overdue.length ? `${overdue.length} prazo(s) vencido(s) pedem conferência imediata.` : 'Seus prazos, audiências e publicações em um só lugar.'}</h2>
      <p>Versão independente e privada: qualquer pessoa pode abrir esta tela pública, mas os dados que você cadastrar ficam somente neste navegador/aparelho e não são enviados ao GitHub. Faça backup com frequência.</p>
      <div class="actions" style="justify-content:flex-start;position:relative;z-index:1"><button class="button gold" data-action="sync-djen">Buscar publicações no DJEN</button><button class="button ghost" data-view="publications">Importar publicação</button><button class="button ghost" data-action="backup">Fazer backup</button></div></section>
      <div class="grid cols4" style="margin-top:16px">
        <div class="card stat"><strong>${state.cases.filter((c) => c.status !== 'arquivado').length}</strong><span>processos ativos</span></div>
        <div class="card stat"><strong>${next7.length}</strong><span>prazos nos próximos 7 dias</span></div>
        <div class="card stat"><strong>${unread}</strong><span>publicações não lidas</span></div>
        <div class="card stat"><strong>${money(state.financial.filter((f) => f.status !== 'pago' && f.type !== 'despesa').reduce((s, f) => s + Number(f.amount || 0), 0))}</strong><span>a receber</span></div>
      </div>
      ${lastSync ? `<div class="notice ${lastSync.ok ? 'ok' : 'danger'}" style="margin-top:16px"><strong>Última sincronização ${esc(lastSync.source)}:</strong> ${esc(lastSync.message)} <span class="muted">(${dateTimeBR(lastSync.at)})</span></div>` : ''}
      <div class="grid cols2" style="margin-top:16px">
        <section class="card"><h2>Prazos próximos</h2>${upcomingDeadlines(30).length ? `<div class="list">${upcomingDeadlines(30).slice(0, 8).map(deadlineItem).join('')}</div>` : empty('Cadastre um prazo ou importe uma publicação para começar.')}</section>
        <section class="card"><h2>Próximos compromissos</h2>${events.length ? `<div class="list">${events.map(eventItem).join('')}</div>` : empty('Nenhuma audiência ou compromisso futuro cadastrado.')}</section>
        <section class="card"><h2>Tarefas pendentes</h2>${tasks.length ? `<div class="list">${tasks.map(taskItem).join('')}</div>` : empty('Nenhuma tarefa pendente.')}</section>
        <section class="card"><h2>Privacidade e backup</h2><p class="meta">Esta versão não tem login de servidor nem sincronização entre aparelhos. O PIN opcional protege apenas a abertura neste aparelho. Se limpar os dados do navegador ou trocar de celular sem backup, os cadastros podem ser perdidos.</p><p class="meta"><strong>Último backup:</strong> ${state.settings.lastBackupAt ? dateTimeBR(state.settings.lastBackupAt) : 'ainda não registrado'}</p><div class="actions" style="justify-content:flex-start"><button class="button primary" data-action="backup">Baixar backup JSON</button><button class="button ghost" data-view="settings">Configurar PIN</button></div></section>
      </div>`;
  }

  function deadlineItem(d) {
    const overdue = d.dueDate && d.dueDate < todayISO() && d.status !== 'cumprido';
    return `<article class="item"><div><h3>${esc(d.title || 'Prazo')}</h3><div class="meta">${esc(caseLabel(d.caseId))}<br>Vencimento: <strong>${dateBR(d.dueDate)}</strong> • Interno: ${dateBR(d.internalDate)} • ${esc(d.amount)} ${d.countType === 'calendar' ? 'dias corridos' : 'dias úteis'}<br>${d.confirmed ? badge('confirmado', 'ok') : badge('aguardando confirmação', 'warn')} ${overdue ? badge('vencido', 'danger') : ''} ${d.ambiguous ? badge('ambíguo', 'danger') : ''}</div></div>${itemActions('deadlines', d.id, `<button class="button small" data-memory="${d.id}">Memória</button>`)}</article>`;
  }
  function eventItem(e) {
    return `<article class="item"><div><h3>${esc(e.title || 'Compromisso')}</h3><div class="meta">${dateTimeBR(e.start)}${e.end ? ` até ${dateTimeBR(e.end)}` : ''}<br>${esc(caseLabel(e.caseId))}${e.location ? `<br>${esc(e.location)}` : ''}</div></div>${itemActions('events', e.id)}</article>`;
  }
  function taskItem(t) {
    return `<article class="item"><div><h3>${esc(t.title || 'Tarefa')}</h3><div class="meta">${t.dueDate ? `Para ${dateBR(t.dueDate)} • ` : ''}${esc(t.priority || 'normal')} • ${esc(caseLabel(t.caseId))}</div></div><div class="actions"><button class="button small gold" data-complete-task="${t.id}">Concluir</button>${itemActions('tasks', t.id)}</div></article>`;
  }

  function renderCases() {
    const tribunals = [...new Set(state.cases.map((c) => c.tribunal).filter(Boolean))].sort();
    const rows = state.cases.filter((c) => {
      const hay = C.normalizeText([c.number, c.title, c.opposing, c.tribunal, c.city, c.state, c.subject, clientLabel(c.clientId)].join(' '));
      return (!filters.caseSearch || hay.includes(C.normalizeText(filters.caseSearch))) && (!filters.caseStatus || c.status === filters.caseStatus) && (!filters.caseTribunal || c.tribunal === filters.caseTribunal);
    }).sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    return `<div class="toolbar"><input class="input search" id="caseSearch" placeholder="Buscar por número, cliente, parte, cidade ou assunto" value="${esc(filters.caseSearch)}">
      <select class="input" id="caseStatus"><option value="">Todos os status</option>${['ativo', 'suspenso', 'arquivado', 'encerrado'].map((s) => `<option ${filters.caseStatus === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
      <select class="input" id="caseTribunal"><option value="">Todos os tribunais</option>${tribunals.map((t) => `<option ${filters.caseTribunal === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>
      <span class="spacer"></span><button class="button ghost" data-action="import-csv-cases">Importar CSV</button><button class="button ghost" data-action="export-csv-cases">Exportar CSV</button><button class="button primary" data-new="cases">+ Processo</button></div>
      ${rows.length ? `<div class="list">${rows.map((c) => `<article class="card item"><div><h3>${esc(c.number || 'Sem número CNJ')}</h3><div class="meta"><strong>${esc(c.title || c.subject || 'Processo')}</strong><br>Cliente: ${esc(clientLabel(c.clientId))}${c.opposing ? ` • Parte contrária: ${esc(c.opposing)}` : ''}<br>${esc([c.tribunal, c.organ, c.city, c.state].filter(Boolean).join(' • '))}<br>${badge(c.status || 'ativo', c.status === 'ativo' ? 'ok' : '')} ${badge(c.phase || 'fase não informada')} ${c.source ? badge(c.source, 'gold') : ''}</div>${c.link ? `<p><a href="${esc(c.link)}" target="_blank" rel="noopener">Abrir consulta oficial</a></p>` : ''}</div>${itemActions('cases', c.id, `<button class="button small" data-datajud="${c.id}">Atualizar DataJud</button><button class="button small" data-new-deadline-for="${c.id}">+ Prazo</button>`)}</article>`).join('')}</div>` : empty('Cadastre manualmente, importe CSV ou busque publicações no DJEN.')}`;
  }

  function renderClients() {
    return `<div class="toolbar"><span class="spacer"></span><button class="button primary" data-new="clients">+ Cliente/parte</button></div>
    ${state.clients.length ? `<div class="grid cols2">${state.clients.map((c) => `<article class="card item"><div><h3>${esc(c.name)}</h3><div class="meta">${esc(c.type || 'cliente')}${c.phone ? `<br>${esc(c.phone)}` : ''}${c.email ? `<br>${esc(c.email)}` : ''}${c.city || c.state ? `<br>${esc([c.city, c.state].filter(Boolean).join('/'))}` : ''}${c.notes ? `<br>${esc(c.notes)}` : ''}</div></div>${itemActions('clients', c.id)}</article>`).join('')}</div>` : empty('Cadastre clientes e partes. Evite guardar documentos sensíveis desnecessários.')}`;
  }

  function renderDeadlines() {
    const rows = [...state.deadlines].sort((a, b) => String(a.dueDate || '9999').localeCompare(String(b.dueDate || '9999')));
    return `<div class="notice"><strong>Controle de prazos:</strong> confira sempre a intimação e o calendário da comarca/tribunal. O cálculo mostra a memória dia a dia e sinaliza incertezas; prazo ambíguo não deve ser tratado como data fatal confirmada.</div>
    <div class="toolbar" style="margin-top:16px"><span class="spacer"></span><button class="button ghost" data-action="export-ics">Exportar prazos/audiências (.ics)</button><button class="button primary" data-new="deadlines">+ Prazo</button></div>
    ${rows.length ? `<div class="list">${rows.map((d) => `<article class="card">${deadlineItem(d)}${d.checklist ? `<details style="margin-top:12px"><summary>Checklist</summary><pre>${esc(d.checklist)}</pre></details>` : ''}</article>`).join('')}</div>` : empty('Nenhum prazo cadastrado.')}`;
  }

  function renderAgenda() {
    const rows = [...state.events].sort((a, b) => new Date(a.start || 0) - new Date(b.start || 0));
    return `<div class="toolbar"><button class="button ghost" data-action="export-ics">Exportar ICS</button><button class="button ghost" data-action="import-ics">Importar ICS</button><button class="button" data-action="google-connect">Conectar Google Calendar</button><button class="button" data-action="google-sync">Sincronizar Google</button><span class="spacer"></span><button class="button primary" data-new="events">+ Audiência/compromisso</button></div>
    <div class="notice">O ICS funciona sem conta e pode ser importado no Google Calendar. A integração direta é opcional e exige um OAuth Client ID criado por você; nenhum segredo fica embutido neste app.</div>
    <div style="height:16px"></div>${rows.length ? `<div class="list">${rows.map((e) => `<article class="card">${eventItem(e)}${e.description ? `<p class="meta">${esc(e.description)}</p>` : ''}</article>`).join('')}</div>` : empty('Nenhum compromisso cadastrado.')}`;
  }

  function renderTasks() {
    const rows = [...state.tasks].sort((a, b) => String(a.dueDate || '9999').localeCompare(String(b.dueDate || '9999')));
    return `<div class="toolbar"><span class="spacer"></span><button class="button primary" data-new="tasks">+ Tarefa</button></div>${rows.length ? `<div class="list">${rows.map((t) => `<article class="card">${taskItem(t)}${t.notes ? `<p class="meta">${esc(t.notes)}</p>` : ''}</article>`).join('')}</div>` : empty('Nenhuma tarefa cadastrada.')}`;
  }

  function renderPublications() {
    const rows = state.publications.filter((p) => !filters.pubSearch || C.normalizeText([p.caseNumber, p.tribunal, p.organ, p.text].join(' ')).includes(C.normalizeText(filters.pubSearch)))
      .sort((a, b) => String(b.availabilityDate || '').localeCompare(String(a.availabilityDate || '')));
    return `<section class="card"><h2>Buscar ou importar publicação</h2><p class="meta">A busca DJEN é somente leitura por nome/OAB. Se houver bloqueio, CORS ou indisponibilidade, o app mostra o erro real e você pode colar o texto manualmente.</p>
      <div class="toolbar"><button class="button primary" data-action="sync-djen">Buscar no DJEN (${esc(state.settings.djenDays)} dias)</button><button class="button ghost" data-new="publications">Colar publicação manualmente</button><input class="input search" id="pubSearch" placeholder="Filtrar publicações" value="${esc(filters.pubSearch)}"></div>
      ${state.syncRuns.length ? `<p class="meta"><strong>Última tentativa:</strong> ${esc(state.syncRuns[0].source)} — ${esc(state.syncRuns[0].message)} (${dateTimeBR(state.syncRuns[0].at)})</p>` : ''}</section>
      <div style="height:16px"></div>${rows.length ? `<div class="list">${rows.map((p) => `<article class="card"><div class="item"><div><h3>${esc(p.caseNumber || 'Publicação sem número identificado')}</h3><div class="meta">Disponibilização: ${dateBR(p.availabilityDate)} • ${esc([p.tribunal, p.organ].filter(Boolean).join(' • '))}<br>${badge(p.source || 'manual', 'gold')} ${p.read ? badge('lida', 'ok') : badge('não lida', 'warn')} ${p.suggestedAmount ? badge(`prazo sugerido: ${p.suggestedAmount} dias`, 'warn') : ''}</div></div>
      <div class="actions"><button class="button small" data-review-pub="${p.id}">Revisar/criar prazo</button><button class="button small ghost" data-toggle-read="${p.id}">${p.read ? 'Marcar não lida' : 'Marcar lida'}</button>${itemActions('publications', p.id)}</div></div><details style="margin-top:12px"><summary>Texto da publicação</summary><pre>${esc(p.text || '')}</pre></details></article>`).join('')}</div>` : empty('Nenhuma publicação importada ainda.')}`;
  }

  function renderMovements() {
    const rows = [...state.movements].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    return `<div class="toolbar"><span class="spacer"></span><button class="button primary" data-new="movements">+ Movimentação</button></div>${rows.length ? `<div class="list">${rows.map((m) => `<article class="card item"><div><h3>${esc(m.title || 'Movimentação')}</h3><div class="meta">${dateBR(m.date)} • ${esc(caseLabel(m.caseId))}<br>${esc(m.description || '')}<br>${m.source ? badge(m.source, 'gold') : ''}</div></div>${itemActions('movements', m.id)}</article>`).join('')}</div>` : empty('Movimentações do DataJud e registros manuais aparecem aqui.')}`;
  }

  function renderDocuments() {
    return `<div class="toolbar"><span class="spacer"></span><button class="button primary" data-new="documents">+ Documento/link</button></div>
    <div class="notice">Por segurança e espaço, esta versão guarda metadados e links, não o arquivo inteiro. Guarde os arquivos originais em pasta segura e faça backup.</div><div style="height:16px"></div>
    ${state.documents.length ? `<div class="grid cols2">${state.documents.map((d) => `<article class="card item"><div><h3>${esc(d.title)}</h3><div class="meta">${esc(d.type || 'documento')} • ${dateBR(d.date)}<br>${esc(caseLabel(d.caseId))}${d.notes ? `<br>${esc(d.notes)}` : ''}</div>${d.link ? `<p><a href="${esc(d.link)}" target="_blank" rel="noopener">Abrir documento</a></p>` : ''}</div>${itemActions('documents', d.id)}</article>`).join('')}</div>` : empty('Nenhum documento registrado.')}`;
  }

  function renderFinancial() {
    const rows = state.financial.filter((f) => !filters.financeStatus || f.status === filters.financeStatus).sort((a, b) => String(a.dueDate || '9999').localeCompare(String(b.dueDate || '9999')));
    const receivable = state.financial.filter((f) => f.type !== 'despesa' && f.status !== 'pago').reduce((s, f) => s + Number(f.amount || 0), 0);
    const received = state.financial.filter((f) => f.type !== 'despesa' && f.status === 'pago').reduce((s, f) => s + Number(f.amount || 0), 0);
    const expenses = state.financial.filter((f) => f.type === 'despesa').reduce((s, f) => s + Number(f.amount || 0), 0);
    return `<div class="grid cols3"><div class="card stat"><strong>${money(receivable)}</strong><span>a receber</span></div><div class="card stat"><strong>${money(received)}</strong><span>recebido</span></div><div class="card stat"><strong>${money(expenses)}</strong><span>custas/despesas registradas</span></div></div>
    <div class="toolbar" style="margin-top:16px"><select class="input" id="financeStatus"><option value="">Todos</option>${['pendente', 'pago', 'atrasado', 'cancelado'].map((s) => `<option ${filters.financeStatus === s ? 'selected' : ''}>${s}</option>`).join('')}</select><span class="spacer"></span><button class="button ghost" data-action="export-csv-financial">Exportar CSV</button><button class="button primary" data-new="financial">+ Lançamento</button></div>
    ${rows.length ? `<div class="card table-wrap"><table class="table"><thead><tr><th>Descrição</th><th>Cliente/processo</th><th>Vencimento</th><th>Status</th><th class="right">Valor</th><th></th></tr></thead><tbody>${rows.map((f) => `<tr><td><strong>${esc(f.description || f.type)}</strong><br><span class="meta">${esc(f.type)}</span></td><td>${esc(clientLabel(f.clientId))}<br><span class="meta">${esc(caseLabel(f.caseId))}</span></td><td>${dateBR(f.dueDate)}</td><td>${badge(f.status || 'pendente', f.status === 'pago' ? 'ok' : f.status === 'atrasado' ? 'danger' : 'warn')}</td><td class="right nowrap">${money(f.amount)}</td><td>${itemActions('financial', f.id)}</td></tr>`).join('')}</tbody></table></div>` : empty('Nenhum lançamento financeiro.')}`;
  }

  function renderJurisdictions() {
    return `<div class="notice"><strong>Calendário por jurisdição:</strong> cadastre feriados municipais, estaduais e suspensões de expediente por tribunal/comarca. Sem isso, o cálculo avisa que pode estar incompleto.</div>
    <div class="toolbar" style="margin-top:16px"><span class="spacer"></span><button class="button primary" data-new="jurisdictions">+ Calendário local</button></div>
    ${state.jurisdictions.length ? `<div class="grid cols2">${state.jurisdictions.map((j) => `<article class="card item"><div><h3>${esc(j.name)}</h3><div class="meta">${esc([j.tribunal, j.organ, j.city, j.state].filter(Boolean).join(' • '))}<br>${String(j.holidays || '').split('\n').filter(Boolean).length} feriado(s)/suspensão(ões) cadastrado(s)<br>${j.confirmed ? badge('confirmado', 'ok') : badge('não confirmado', 'warn')}</div>${j.sourceUrl ? `<p><a href="${esc(j.sourceUrl)}" target="_blank" rel="noopener">Fonte oficial</a></p>` : ''}</div>${itemActions('jurisdictions', j.id)}</article>`).join('')}</div>` : empty('Exemplo: TJMA — Comarca de Colinas/MA, com feriados municipais e suspensões do tribunal.')}`;
  }

  function groupCount(rows, key) {
    return rows.reduce((acc, row) => { const k = row[key] || 'Não informado'; acc[k] = (acc[k] || 0) + 1; return acc; }, {});
  }
  function renderReports() {
    const byStatus = groupCount(state.cases, 'status');
    const byTribunal = groupCount(state.cases, 'tribunal');
    const overdue = state.deadlines.filter((d) => d.status !== 'cumprido' && d.dueDate < todayISO());
    return `<div class="toolbar"><button class="button ghost" data-action="print">Imprimir / salvar PDF</button><button class="button ghost" data-action="export-csv-cases">Processos CSV</button><button class="button ghost" data-action="export-csv-financial">Financeiro CSV</button><button class="button primary" data-action="backup">Backup completo JSON</button></div>
    <div class="grid cols3"><div class="card stat"><strong>${state.cases.length}</strong><span>processos cadastrados</span></div><div class="card stat"><strong>${overdue.length}</strong><span>prazos vencidos não cumpridos</span></div><div class="card stat"><strong>${state.publications.filter((p) => !p.read).length}</strong><span>publicações não lidas</span></div></div>
    <div class="grid cols2" style="margin-top:16px"><section class="card"><h2>Processos por status</h2>${Object.keys(byStatus).length ? Object.entries(byStatus).map(([k, v]) => `<p><strong>${esc(k)}:</strong> ${v}</p>`).join('') : empty('Sem processos.')}</section>
    <section class="card"><h2>Processos por tribunal</h2>${Object.keys(byTribunal).length ? Object.entries(byTribunal).map(([k, v]) => `<p><strong>${esc(k)}:</strong> ${v}</p>`).join('') : empty('Sem processos.')}</section>
    <section class="card"><h2>Prazos vencidos</h2>${overdue.length ? overdue.map(deadlineItem).join('') : '<p class="meta">Nenhum prazo vencido pendente.</p>'}</section>
    <section class="card"><h2>Financeiro resumido</h2><p>A receber: <strong>${money(state.financial.filter((f) => f.type !== 'despesa' && f.status !== 'pago').reduce((s, f) => s + Number(f.amount || 0), 0))}</strong></p><p>Recebido: <strong>${money(state.financial.filter((f) => f.type !== 'despesa' && f.status === 'pago').reduce((s, f) => s + Number(f.amount || 0), 0))}</strong></p><p>Custas/despesas: <strong>${money(state.financial.filter((f) => f.type === 'despesa').reduce((s, f) => s + Number(f.amount || 0), 0))}</strong></p></section></div>`;
  }

  function renderSettings() {
    const p = state.profile, s = state.settings;
    return `<div class="grid cols2">
    <section class="card"><h2>Perfil</h2><form id="profileForm" class="form-grid">
      ${field('name', 'Nome completo', p.name)}${field('oabNumber', 'Número OAB', p.oabNumber)}${field('oabUf', 'UF da OAB', p.oabUf)}${field('email', 'E-mail', p.email, 'email')}${field('phone', 'Telefone/WhatsApp', p.phone)}${field('city', 'Cidade', p.city)}${field('state', 'Estado', p.state)}
      <div class="field full"><button class="button primary" type="submit">Salvar perfil</button></div></form></section>
    <section class="card"><h2>Privacidade neste aparelho</h2><p class="meta">A página pode ser aberta por qualquer pessoa, mas os cadastros ficam somente no navegador/aparelho de quem usa e não são enviados ao GitHub. Não há login de servidor nem sincronização multiaparelho nesta versão.</p>
      <p class="meta"><strong>PIN local:</strong> ${s.pinHash ? 'ativado' : 'desativado'}</p><div class="actions" style="justify-content:flex-start"><button class="button primary" data-action="set-pin">${s.pinHash ? 'Trocar PIN' : 'Criar PIN'}</button>${s.pinHash ? '<button class="button danger" data-action="remove-pin">Remover PIN</button><button class="button ghost" data-action="lock-now">Bloquear agora</button>' : ''}</div>
      <p class="meta">O PIN é uma trava local de abertura. Ele não criptografa o banco do navegador nem substitui a senha do celular. Faça backup JSON regularmente.</p></section>
    <section class="card"><h2>Integrações oficiais</h2><form id="settingsForm" class="form-grid">
      ${field('djenDays', 'DJEN: buscar últimos dias', s.djenDays, 'number')}
      <label class="checkline field full"><input type="checkbox" name="searchByName" ${s.searchByName ? 'checked' : ''}><span>Buscar também pelo nome, além da OAB</span></label>
      ${field('datajudKey', 'Chave pública DataJud (opcional)', s.datajudKey, 'password', 'Cole a chave pública vigente da wiki oficial do CNJ. Fica só neste aparelho.')}
      ${field('googleClientId', 'Google OAuth Client ID (opcional)', s.googleClientId, 'text', 'Client ID Web criado por você. Não cole Client Secret nem senha.')}
      ${field('googleCalendarId', 'ID do Google Calendar', s.googleCalendarId || 'primary')}
      <div class="field full"><button class="button primary" type="submit">Salvar integrações</button></div></form>
      <p class="meta">DJEN/DataJud são somente leitura. Bloqueio, CORS ou indisponibilidade serão mostrados sem contorno.</p></section>
    <section class="card"><h2>Backup e restauração</h2><p class="meta">Último backup registrado: ${s.lastBackupAt ? dateTimeBR(s.lastBackupAt) : 'nenhum'}.</p>
      <div class="actions" style="justify-content:flex-start"><button class="button primary" data-action="backup">Baixar backup JSON</button><button class="button ghost" data-action="restore">Restaurar backup</button><button class="button ghost" data-action="export-csv-cases">Processos CSV</button><button class="button ghost" data-action="import-csv-cases">Importar processos CSV</button></div>
      <hr><p class="meta">Apagar todos os dados locais deste aparelho:</p><button class="button danger" data-action="reset">Apagar dados locais</button></section>
    </div>`;
  }
  function field(name, label, value = '', type = 'text', help = '') {
    return `<div class="field"><label for="f-${name}">${esc(label)}</label><input class="input" id="f-${name}" name="${name}" type="${type}" value="${esc(value)}">${help ? `<small>${esc(help)}</small>` : ''}</div>`;
  }

  function render() {
    renderNav();
    const views = { today: renderToday, cases: renderCases, clients: renderClients, deadlines: renderDeadlines, agenda: renderAgenda, tasks: renderTasks, publications: renderPublications, movements: renderMovements, documents: renderDocuments, financial: renderFinancial, jurisdictions: renderJurisdictions, reports: renderReports, settings: renderSettings };
    $('#view').innerHTML = (views[currentView] || renderToday)();
    bindViewEvents();
  }

  const SCHEMAS = {
    cases: { title: 'Processo', fields: [
      ['number', 'Número CNJ', 'text'], ['title', 'Título/resumo', 'text'], ['clientId', 'Cliente', 'client'], ['opposing', 'Parte contrária', 'text'],
      ['area', 'Área', 'select', ['Civil', 'Consumidor/Bancário', 'Família', 'Trabalhista', 'Penal', 'Administrativo', 'Tributário', 'Digital', 'Outro']],
      ['tribunal', 'Tribunal', 'text'], ['organ', 'Órgão julgador/vara', 'text'], ['city', 'Cidade/comarca', 'text'], ['state', 'Estado (UF)', 'text'],
      ['className', 'Classe', 'text'], ['subject', 'Assunto', 'text'], ['phase', 'Fase', 'text'],
      ['status', 'Status', 'select', ['ativo', 'suspenso', 'arquivado', 'encerrado']], ['distributionDate', 'Data de distribuição', 'date'],
      ['datajudAlias', 'Alias DataJud (opcional)', 'text'], ['link', 'Link da consulta oficial', 'url'], ['notes', 'Observações', 'textarea']
    ]},
    clients: { title: 'Cliente/parte', fields: [['name', 'Nome', 'text'], ['type', 'Tipo', 'select', ['cliente', 'parte contrária', 'testemunha', 'outro']], ['phone', 'Telefone/WhatsApp', 'text'], ['email', 'E-mail', 'email'], ['city', 'Cidade', 'text'], ['state', 'Estado (UF)', 'text'], ['document', 'Documento (opcional)', 'text'], ['notes', 'Observações', 'textarea']] },
    deadlines: { title: 'Prazo', fields: [
      ['caseId', 'Processo', 'case'], ['title', 'Providência', 'text'], ['regime', 'Regime', 'select', Object.entries(C.REGIMES).map(([k, v]) => [k, v.label])],
      ['startEvent', 'Evento inicial', 'select', [['disponibilizacao', 'Disponibilização no DJEN'], ['publicacao', 'Data da publicação'], ['intimacao_pessoal', 'Intimação pessoal/Domicílio'], ['primeiro_dia', 'Data informada já é o 1º dia']]],
      ['eventDate', 'Data do evento', 'date'], ['amount', 'Quantidade de dias', 'number'], ['countType', 'Contagem', 'select', [['', 'Automática pelo regime'], ['business', 'Dias úteis'], ['calendar', 'Dias corridos']]],
      ['recess', 'Recesso 20/12–20/01', 'select', [['auto', 'Automático pelo regime'], ['true', 'Aplicar'], ['false', 'Não aplicar']]],
      ['internalDays', 'Prazo interno: dias úteis antes', 'number'], ['jurisdictionId', 'Calendário local', 'jurisdiction'],
      ['status', 'Status', 'select', ['pendente', 'cumprido', 'suspenso']], ['confirmed', 'Prazo conferido e confirmado', 'checkbox'], ['ambiguous', 'Prazo ambíguo / precisa conferência', 'checkbox'],
      ['checklist', 'Checklist (um item por linha)', 'textarea'], ['notes', 'Observações', 'textarea']
    ]},
    events: { title: 'Audiência/compromisso', fields: [['title', 'Título', 'text'], ['type', 'Tipo', 'select', ['audiência', 'reunião', 'compromisso', 'prazo interno', 'outro']], ['caseId', 'Processo', 'case'], ['start', 'Início', 'datetime'], ['end', 'Fim', 'datetime'], ['location', 'Local/link da videoconferência', 'text'], ['status', 'Status', 'select', ['agendado', 'realizado', 'cancelado']], ['description', 'Descrição', 'textarea']] },
    tasks: { title: 'Tarefa', fields: [['title', 'Tarefa', 'text'], ['caseId', 'Processo', 'case'], ['dueDate', 'Data', 'date'], ['priority', 'Prioridade', 'select', ['alta', 'normal', 'baixa']], ['status', 'Status', 'select', ['pendente', 'em andamento', 'concluída']], ['notes', 'Observações', 'textarea']] },
    publications: { title: 'Publicação', fields: [['caseNumber', 'Número CNJ', 'text'], ['availabilityDate', 'Data de disponibilização', 'date'], ['tribunal', 'Tribunal', 'text'], ['organ', 'Órgão julgador', 'text'], ['source', 'Fonte', 'text'], ['text', 'Texto completo da publicação', 'textarea']] },
    movements: { title: 'Movimentação', fields: [['caseId', 'Processo', 'case'], ['date', 'Data', 'date'], ['title', 'Movimento', 'text'], ['description', 'Descrição', 'textarea'], ['source', 'Fonte', 'text']] },
    documents: { title: 'Documento/link', fields: [['caseId', 'Processo', 'case'], ['title', 'Título', 'text'], ['type', 'Tipo', 'text'], ['date', 'Data', 'date'], ['link', 'Link', 'url'], ['notes', 'Observações', 'textarea']] },
    financial: { title: 'Lançamento financeiro', fields: [['type', 'Tipo', 'select', ['honorários', 'custas', 'despesa', 'acordo', 'outro']], ['description', 'Descrição', 'text'], ['clientId', 'Cliente', 'client'], ['caseId', 'Processo', 'case'], ['amount', 'Valor (R$)', 'money'], ['dueDate', 'Vencimento', 'date'], ['paidDate', 'Data do pagamento', 'date'], ['status', 'Status', 'select', ['pendente', 'pago', 'atrasado', 'cancelado']], ['paymentMethod', 'Forma de pagamento', 'text'], ['notes', 'Observações', 'textarea']] },
    jurisdictions: { title: 'Calendário local', fields: [['name', 'Nome do calendário', 'text'], ['tribunal', 'Tribunal', 'text'], ['organ', 'Órgão/comarca', 'text'], ['city', 'Cidade', 'text'], ['state', 'Estado (UF)', 'text'], ['holidays', 'Feriados/suspensões: AAAA-MM-DD | nome', 'textarea'], ['workingExceptions', 'Dias úteis excepcionais: AAAA-MM-DD', 'textarea'], ['sourceUrl', 'URL da fonte oficial', 'url'], ['confirmed', 'Calendário conferido na fonte oficial', 'checkbox']] }
  };

  function optionsFor(type, value) {
    let rows = [];
    if (type === 'case') rows = [['', 'Sem processo'], ...state.cases.map((c) => [c.id, caseLabel(c.id)])];
    if (type === 'client') rows = [['', 'Sem cliente'], ...state.clients.map((c) => [c.id, c.name])];
    if (type === 'jurisdiction') rows = [['', 'Sem calendário local confirmado'], ...state.jurisdictions.map((j) => [j.id, j.name])];
    return rows.map(([v, label]) => `<option value="${esc(v)}" ${String(value || '') === String(v) ? 'selected' : ''}>${esc(label)}</option>`).join('');
  }
  function formField([name, label, type, options], item) {
    const value = item[name] ?? '';
    const full = type === 'textarea' ? ' full' : '';
    if (type === 'checkbox') return `<label class="checkline field${full}"><input type="checkbox" name="${name}" ${value ? 'checked' : ''}><span>${esc(label)}</span></label>`;
    if (type === 'textarea') return `<div class="field${full}"><label>${esc(label)}</label><textarea class="input" name="${name}" rows="6">${esc(value)}</textarea></div>`;
    if (type === 'select') {
      const opts = options.map((o) => Array.isArray(o) ? o : [o, o]).map(([v, l]) => `<option value="${esc(v)}" ${String(value) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('');
      return `<div class="field"><label>${esc(label)}</label><select class="input" name="${name}">${opts}</select></div>`;
    }
    if (['case', 'client', 'jurisdiction'].includes(type)) return `<div class="field"><label>${esc(label)}</label><select class="input" name="${name}">${optionsFor(type, value)}</select></div>`;
    const inputType = type === 'datetime' ? 'datetime-local' : type === 'money' ? 'number' : type;
    const inputValue = type === 'datetime' ? nowLocalInput(value) : value;
    return `<div class="field"><label>${esc(label)}</label><input class="input" name="${name}" type="${inputType}" ${type === 'money' ? 'step="0.01" min="0"' : ''} value="${esc(inputValue)}"></div>`;
  }

  let modalHandler = null;
  function openModal(title, bodyHTML, onSave, saveLabel = 'Salvar') {
    $('#modalTitle').textContent = title;
    $('#modalBody').innerHTML = bodyHTML;
    $('#modalSave').textContent = saveLabel;
    modalHandler = onSave;
    const modal = $('#modal');
    if (!modal.open) modal.showModal();
  }
  function closeModal() { const m = $('#modal'); if (m.open) m.close(); modalHandler = null; }
  function formDataObject(form) {
    const data = {};
    new FormData(form).forEach((value, key) => { data[key] = value; });
    $$('input[type="checkbox"]', form).forEach((input) => { data[input.name] = input.checked; });
    return data;
  }

  function defaultsFor(collection, preset = {}) {
    const base = { id: C.uid(collection.slice(0, -1)), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), ...preset };
    if (collection === 'cases') Object.assign(base, { status: 'ativo', phase: 'conhecimento' }, preset);
    if (collection === 'deadlines') Object.assign(base, { regime: 'cpc', startEvent: 'disponibilizacao', eventDate: todayISO(), amount: 15, internalDays: 2, status: 'pendente', confirmed: false }, preset);
    if (collection === 'events') Object.assign(base, { type: 'audiência', start: new Date(Date.now() + 86400000).toISOString(), end: new Date(Date.now() + 90000000).toISOString(), status: 'agendado' }, preset);
    if (collection === 'tasks') Object.assign(base, { dueDate: todayISO(), priority: 'normal', status: 'pendente' }, preset);
    if (collection === 'publications') Object.assign(base, { availabilityDate: todayISO(), source: 'manual', read: false }, preset);
    if (collection === 'financial') Object.assign(base, { type: 'honorários', status: 'pendente', dueDate: todayISO(), amount: '' }, preset);
    return base;
  }

  function parseLocalHolidays(jurisdiction) {
    if (!jurisdiction) return [];
    return String(jurisdiction.holidays || '').split('\n').map((line) => {
      const [date, ...rest] = line.split('|').map((s) => s.trim());
      return /^\d{4}-\d{2}-\d{2}$/.test(date) ? { date, name: rest.join(' | ') || 'Feriado/suspensão local', scope: 'local' } : null;
    }).filter(Boolean);
  }
  function computeDeadline(item) {
    const jurisdiction = state.jurisdictions.find((j) => j.id === item.jurisdictionId);
    const result = C.calculateDeadline({
      regime: item.regime, startEvent: item.startEvent, eventDate: item.eventDate, amount: item.amount,
      countType: item.countType || undefined,
      recess: item.recess === 'true' ? true : item.recess === 'false' ? false : undefined,
      internalDays: item.internalDays, localHolidays: parseLocalHolidays(jurisdiction),
      workingExceptions: String(jurisdiction?.workingExceptions || '').split(/\s+/).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)),
      hasLocalCalendar: Boolean(jurisdiction?.confirmed), ambiguous: item.ambiguous
    });
    return { ...item, publicationDate: result.publicationDate, firstDay: result.firstDay, dueDate: result.dueDate, internalDate: result.internalDate, memory: result.memory, warnings: result.warnings, calculation: result };
  }

  function normalizeItem(collection, raw, existing) {
    const item = { ...existing, ...raw, updatedAt: new Date().toISOString() };
    if (collection === 'cases') item.number = C.formatCNJ(item.number || '');
    if (collection === 'deadlines') return computeDeadline(item);
    if (collection === 'events') {
      item.start = item.start ? new Date(item.start).toISOString() : '';
      item.end = item.end ? new Date(item.end).toISOString() : '';
    }
    if (collection === 'financial') item.amount = Number(String(item.amount || 0).replace(',', '.')) || 0;
    if (collection === 'publications') {
      item.caseNumber = C.extractCNJ(item.text) || C.formatCNJ(item.caseNumber || '');
      const found = C.extractDeadline(item.text);
      item.suggestedAmount = found?.amount || '';
      item.suggestedUnit = found?.unit || '';
      item.fingerprint = C.publicationFingerprint(item);
      const linked = C.findCaseByCNJ(state.cases, item.caseNumber);
      if (linked) item.caseId = linked.id;
    }
    return item;
  }

  function openForm(collection, id, preset = {}) {
    const schema = SCHEMAS[collection];
    const existing = id ? state[collection].find((x) => x.id === id) : defaultsFor(collection, preset);
    if (!existing) return toast('Registro não encontrado.');
    openModal(`${id ? 'Editar' : 'Novo'} ${schema.title.toLowerCase()}`, `<div class="form-grid">${schema.fields.map((f) => formField(f, existing)).join('')}</div>`, async (form) => {
      let item = normalizeItem(collection, formDataObject(form), existing);
      if (collection === 'cases' && item.number) {
        const duplicate = state.cases.find((c) => c.id !== item.id && C.digits(c.number) === C.digits(item.number));
        if (duplicate) { toast('Já existe processo com esse número CNJ. Edite o cadastro existente para não duplicar.'); return false; }
      }
      if (collection === 'publications') {
        const duplicate = state.publications.find((p) => p.id !== item.id && (p.fingerprint || C.publicationFingerprint(p)) === item.fingerprint);
        if (duplicate) { toast('Publicação duplicada: ela já estava cadastrada.'); return false; }
      }
      const index = state[collection].findIndex((x) => x.id === item.id);
      if (index >= 0) state[collection][index] = item; else state[collection].unshift(item);
      await save('Registro salvo neste aparelho.');
      render();
      return true;
    });
  }

  function showMemory(id) {
    const d = state.deadlines.find((x) => x.id === id);
    if (!d) return;
    const calc = d.calculation || computeDeadline(d).calculation;
    const rows = (calc.memory || []).map((m) => `<tr><td>${dateBR(m.date)}</td><td>${esc(m.weekday)}</td><td>${m.counted ? `<strong>${m.count}</strong>` : '—'}</td><td>${esc(m.reason)}</td></tr>`).join('');
    openModal('Memória de cálculo do prazo', `
      <div class="grid cols2"><div class="card"><h3>Datas</h3><p class="meta">Evento: ${dateBR(calc.eventDate)}<br>Publicação considerada: ${dateBR(calc.publicationDate)}<br>Primeiro dia: ${dateBR(calc.firstDay)}<br><strong>Vencimento: ${dateBR(calc.dueDate)}</strong><br>Prazo interno: ${dateBR(calc.internalDate)}</p></div>
      <div class="card"><h3>Regra aplicada</h3><p class="meta">${esc(calc.regimeLabel)} • ${calc.amount} ${calc.countType === 'calendar' ? 'dias corridos' : 'dias úteis'}<br>Recesso: ${calc.recess ? 'aplicado' : 'não aplicado'}<br>Calendário local: ${esc(jurisdictionLabel(d.jurisdictionId))}</p></div></div>
      ${(calc.warnings || []).length ? `<div class="notice" style="margin-top:14px"><strong>Avisos:</strong><ul>${calc.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul></div>` : ''}
      <div class="table-wrap" style="margin-top:14px"><table class="table"><thead><tr><th>Data</th><th>Dia</th><th>Contagem</th><th>Motivo</th></tr></thead><tbody>${rows}</tbody></table></div>`, async () => true, 'Fechar');
  }

  function reviewPublication(id) {
    const pub = state.publications.find((p) => p.id === id);
    if (!pub) return;
    const existingCase = C.findCaseByCNJ(state.cases, pub.caseNumber);
    openModal('Revisar publicação e criar prazo', `
      <div class="notice">Confira o texto, o número do processo e o prazo. Nada é confirmado automaticamente quando o prazo é ambíguo.</div>
      <div class="form-grid" style="margin-top:14px">
        <div class="field"><label>Número CNJ</label><input class="input" name="caseNumber" value="${esc(pub.caseNumber || '')}"></div>
        <div class="field"><label>Título do processo</label><input class="input" name="caseTitle" value="${esc(existingCase?.title || '')}" placeholder="Ex.: Ação de indenização"></div>
        <div class="field"><label>Cidade/comarca</label><input class="input" name="city" value="${esc(existingCase?.city || '')}"></div>
        <div class="field"><label>Estado (UF)</label><input class="input" name="state" value="${esc(existingCase?.state || '')}"></div>
        <div class="field"><label>Providência</label><input class="input" name="title" value="Cumprir publicação de ${dateBR(pub.availabilityDate)}"></div>
        <div class="field"><label>Quantidade de dias</label><input class="input" name="amount" type="number" min="0" value="${esc(pub.suggestedAmount || '')}"></div>
        <div class="field"><label>Regime</label><select class="input" name="regime">${Object.entries(C.REGIMES).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('')}</select></div>
        <div class="field"><label>Calendário local</label><select class="input" name="jurisdictionId">${optionsFor('jurisdiction', '')}</select></div>
        <label class="checkline field"><input type="checkbox" name="confirmed"><span>Conferi e confirmo este prazo</span></label>
        <label class="checkline field"><input type="checkbox" name="ambiguous" ${pub.suggestedAmount ? '' : 'checked'}><span>Prazo ambíguo/sem prazo expresso</span></label>
      </div><details style="margin-top:14px"><summary>Texto da publicação</summary><pre>${esc(pub.text || '')}</pre></details>`, async (form) => {
      const data = formDataObject(form);
      let caseItem = C.findCaseByCNJ(state.cases, data.caseNumber);
      if (!caseItem && data.caseNumber) {
        caseItem = { ...defaultsFor('cases'), number: C.formatCNJ(data.caseNumber), title: data.caseTitle, tribunal: pub.tribunal || '', organ: pub.organ || '', city: data.city, state: data.state, status: 'ativo', source: pub.source || 'publicação' };
        state.cases.unshift(caseItem);
      } else if (caseItem) {
        caseItem.title = caseItem.title || data.caseTitle; caseItem.city = caseItem.city || data.city; caseItem.state = caseItem.state || data.state;
      }
      pub.caseId = caseItem?.id || ''; pub.caseNumber = C.formatCNJ(data.caseNumber || pub.caseNumber); pub.read = true;
      if (Number(data.amount) > 0) {
        const deadline = computeDeadline({ ...defaultsFor('deadlines'), caseId: caseItem?.id || '', title: data.title, regime: data.regime, startEvent: 'disponibilizacao', eventDate: pub.availabilityDate, amount: data.amount, countType: pub.suggestedUnit || '', jurisdictionId: data.jurisdictionId, confirmed: data.confirmed, ambiguous: data.ambiguous, publicationId: pub.id });
        state.deadlines.unshift(deadline);
      }
      await save('Publicação revisada e vinculada.');
      render();
      return true;
    }, 'Salvar revisão');
  }

  function download(filename, content, type = 'application/octet-stream') {
    const blob = content instanceof Blob ? content : new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function backup() {
    state.settings.lastBackupAt = new Date().toISOString();
    await save();
    const safeState = JSON.parse(JSON.stringify(state));
    safeState.settings.pinSalt = ''; safeState.settings.pinHash = ''; safeState.settings.datajudKey = '';
    download(`gerenciador-processos-backup-${todayISO()}.json`, JSON.stringify({ app: 'Gerenciador de Processos', exportedAt: new Date().toISOString(), state: safeState }, null, 2), 'application/json');
    toast('Backup baixado. Guarde em local seguro.');
    render();
  }
  function chooseFile(accept, handler) {
    const input = $('#fileInput');
    input.accept = accept; input.value = '';
    input.onchange = async () => { if (input.files[0]) await handler(input.files[0]); };
    input.click();
  }
  async function restoreBackup(file) {
    try {
      const parsed = JSON.parse(await file.text());
      const valid = C.validateBackup(parsed);
      if (!valid.ok) return toast(valid.error);
      if (!confirm('Restaurar este backup substituirá os dados atuais deste aparelho. Continuar?')) return;
      state = mergeState(valid.state);
      await save('Backup restaurado neste aparelho.');
      render();
    } catch { toast('Não consegui ler esse backup JSON.'); }
  }
  function exportCasesCSV() {
    download('processos.csv', '\uFEFF' + C.toCSV(state.cases, [
      { label: 'numero', value: (c) => c.number }, { label: 'titulo', key: 'title' }, { label: 'cliente', value: (c) => clientLabel(c.clientId) },
      { label: 'parte_contraria', key: 'opposing' }, { label: 'tribunal', key: 'tribunal' }, { label: 'orgao', key: 'organ' },
      { label: 'cidade', key: 'city' }, { label: 'estado', key: 'state' }, { label: 'classe', key: 'className' },
      { label: 'assunto', key: 'subject' }, { label: 'fase', key: 'phase' }, { label: 'status', key: 'status' }
    ]), 'text/csv;charset=utf-8');
  }
  async function importCasesCSV(file) {
    const rows = C.parseCSV(await file.text());
    let added = 0, skipped = 0;
    rows.forEach((row) => {
      const number = C.formatCNJ(row.numero || row.numero_cnj || row.processo || '');
      if (number && C.findCaseByCNJ(state.cases, number)) { skipped++; return; }
      state.cases.unshift({ ...defaultsFor('cases'), number, title: row.titulo || row.resumo || '', opposing: row.parte_contraria || '', tribunal: row.tribunal || '', organ: row.orgao || row.vara || '', city: row.cidade || row.comarca || '', state: row.estado || row.uf || '', className: row.classe || '', subject: row.assunto || '', phase: row.fase || '', status: row.status || 'ativo', source: 'CSV importado' });
      added++;
    });
    await save(`${added} processo(s) importado(s); ${skipped} duplicado(s) ignorado(s).`);
    render();
  }
  function exportFinancialCSV() {
    download('financeiro.csv', '\uFEFF' + C.toCSV(state.financial, [
      { label: 'tipo', key: 'type' }, { label: 'descricao', key: 'description' }, { label: 'cliente', value: (f) => clientLabel(f.clientId) },
      { label: 'processo', value: (f) => caseLabel(f.caseId) }, { label: 'valor', key: 'amount' }, { label: 'vencimento', key: 'dueDate' },
      { label: 'pagamento', key: 'paidDate' }, { label: 'status', key: 'status' }
    ]), 'text/csv;charset=utf-8');
  }
  function agendaICSItems() {
    const events = state.events.map((e) => ({ ...e, description: [e.description, caseLabel(e.caseId)].filter(Boolean).join('\n') }));
    const deadlines = state.deadlines.filter((d) => d.dueDate && d.status !== 'cumprido').flatMap((d) => [
      { id: `deadline-${d.id}`, title: `Prazo fatal: ${d.title}`, start: `${d.dueDate}T12:00:00-03:00`, end: `${d.dueDate}T13:00:00-03:00`, description: caseLabel(d.caseId) },
      ...(d.internalDate ? [{ id: `internal-${d.id}`, title: `Prazo interno: ${d.title}`, start: `${d.internalDate}T09:00:00-03:00`, end: `${d.internalDate}T10:00:00-03:00`, description: caseLabel(d.caseId) }] : [])
    ]);
    return [...events, ...deadlines];
  }

  async function logSync(source, ok, message) {
    state.syncRuns.unshift({ id: C.uid('sync'), source, ok, message, at: new Date().toISOString() });
    state.syncRuns = state.syncRuns.slice(0, 30);
    await save();
  }
  function mapDJENItem(item) {
    const text = item.texto || item.teor || item.conteudo || item.descricao || '';
    const caseNumber = C.formatCNJ(item.numeroProcesso || item.numero_processo || C.extractCNJ(text));
    const pub = {
      id: C.uid('pub'), caseNumber,
      availabilityDate: String(item.dataDisponibilizacao || item.data_disponibilizacao || item.data || todayISO()).slice(0, 10),
      tribunal: item.siglaTribunal || item.tribunal || '', organ: item.nomeOrgao || item.orgao || item.orgaoJulgador || '',
      text, source: 'DJEN/CNJ', externalId: item.hash || item.id || '', link: item.link || item.url || '', read: false,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    };
    const found = C.extractDeadline(text);
    pub.suggestedAmount = found?.amount || ''; pub.suggestedUnit = found?.unit || '';
    pub.fingerprint = C.publicationFingerprint(pub);
    const linked = C.findCaseByCNJ(state.cases, caseNumber);
    if (linked) pub.caseId = linked.id;
    return pub;
  }
  async function fetchDJENPage(params) {
    const url = `https://comunicaapi.pje.jus.br/api/v1/comunicacao?${new URLSearchParams(params)}`;
    const response = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`DJEN respondeu HTTP ${response.status}`);
    const data = await response.json();
    return data.items || data.content || data.comunicacoes || [];
  }
  async function syncDJEN() {
    toast('Consultando o DJEN/CNJ…');
    const end = new Date(); const start = new Date(); start.setDate(start.getDate() - Math.max(1, Number(state.settings.djenDays) || 30));
    const base = { dataDisponibilizacaoInicio: start.toISOString().slice(0, 10), dataDisponibilizacaoFim: end.toISOString().slice(0, 10), itensPorPagina: '50' };
    const queries = [
      { ...base, numeroOab: String(state.profile.oabNumber), ufOab: state.profile.oabUf },
      { ...base, numeroOab: `${state.profile.oabNumber}-O`, ufOab: state.profile.oabUf }
    ];
    if (state.settings.searchByName && state.profile.name) queries.push({ ...base, nomeAdvogado: state.profile.name });
    try {
      const found = [];
      for (const query of queries) {
        for (let page = 1; page <= 3; page++) {
          const items = await fetchDJENPage({ ...query, pagina: String(page) });
          found.push(...items.map(mapDJENItem));
          if (items.length < 50) break;
        }
      }
      const unique = C.dedupePublications(found);
      let added = 0, casesAdded = 0;
      unique.forEach((pub) => {
        if (state.publications.some((p) => (p.fingerprint || C.publicationFingerprint(p)) === pub.fingerprint)) return;
        if (pub.caseNumber && !C.findCaseByCNJ(state.cases, pub.caseNumber)) {
          const caseItem = { ...defaultsFor('cases'), number: pub.caseNumber, title: 'Processo localizado em publicação', tribunal: pub.tribunal, organ: pub.organ, status: 'ativo', source: 'DJEN/CNJ' };
          state.cases.unshift(caseItem); pub.caseId = caseItem.id; casesAdded++;
        }
        state.publications.unshift(pub); added++;
      });
      await logSync('DJEN/CNJ', true, `${unique.length} publicação(ões) encontrada(s); ${added} nova(s), ${casesAdded} processo(s) cadastrado(s) para revisão.`);
      toast(`DJEN: ${added} publicação(ões) nova(s).`);
    } catch (error) {
      const message = `Falha na consulta oficial (${error.message || 'rede/CORS indisponível'}). Nenhum dado foi simulado; use a importação manual.`;
      await logSync('DJEN/CNJ', false, message);
      toast(message);
    }
    render();
  }

  async function syncDataJud(caseId) {
    const caseItem = state.cases.find((c) => c.id === caseId);
    if (!caseItem) return;
    const alias = (caseItem.datajudAlias || C.tribunalAliasFromCNJ(caseItem.number) || '').toLowerCase();
    if (!alias || !C.digits(caseItem.number)) return toast('Informe número CNJ válido e, se necessário, o alias DataJud do tribunal.');
    if (!state.settings.datajudKey) return toast('Cole a chave pública vigente do DataJud em Configurações para consultar.');
    toast('Consultando o DataJud/CNJ…');
    try {
      const response = await fetch(`https://api-publica.datajud.cnj.jus.br/api_publica_${alias}/_search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `APIKey ${state.settings.datajudKey}` },
        body: JSON.stringify({ size: 5, query: { match: { numeroProcesso: C.digits(caseItem.number) } } })
      });
      if (!response.ok) throw new Error(`DataJud respondeu HTTP ${response.status}`);
      const data = await response.json();
      const source = data.hits?.hits?.[0]?._source;
      if (!source) throw new Error('processo não localizado na base pública (pode haver atraso ou sigilo)');
      caseItem.className = caseItem.className || source.classe?.nome || '';
      caseItem.subject = caseItem.subject || (source.assuntos || []).map((a) => a.nome).filter(Boolean).join('; ');
      caseItem.organ = caseItem.organ || source.orgaoJulgador?.nome || '';
      caseItem.tribunal = caseItem.tribunal || source.tribunal || alias.toUpperCase();
      let added = 0;
      (source.movimentos || []).forEach((m) => {
        const movement = { id: C.uid('mov'), caseId: caseItem.id, date: String(m.dataHora || '').slice(0, 10), title: m.nome || 'Movimento DataJud', description: (m.complementosTabelados || []).map((x) => x.nome || x.descricao).filter(Boolean).join('; '), source: 'DataJud/CNJ' };
        const key = C.hashString([movement.caseId, movement.date, movement.title].join('|'));
        if (!state.movements.some((x) => C.hashString([x.caseId, x.date, x.title].join('|')) === key)) { state.movements.unshift(movement); added++; }
      });
      await logSync('DataJud/CNJ', true, `${caseItem.number}: metadados atualizados; ${added} movimentação(ões) nova(s). A base pode ter atraso.`);
      toast('DataJud atualizado. Confira a data da última movimentação.');
    } catch (error) {
      const message = `Falha no DataJud (${error.message || 'rede/CORS indisponível'}). Nenhum dado foi simulado.`;
      await logSync('DataJud/CNJ', false, message); toast(message);
    }
    render();
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      if ([...document.scripts].some((s) => s.src === src)) return resolve();
      const script = document.createElement('script'); script.src = src; script.async = true; script.onload = resolve; script.onerror = reject; document.head.appendChild(script);
    });
  }
  async function googleConnect() {
    if (!state.settings.googleClientId) return toast('Informe seu Google OAuth Client ID em Configurações. Não cole senha nem Client Secret.');
    try {
      await loadScript('https://accounts.google.com/gsi/client');
      googleTokenClient = google.accounts.oauth2.initTokenClient({
        client_id: state.settings.googleClientId,
        scope: 'https://www.googleapis.com/auth/calendar.events',
        callback: (resp) => {
          if (resp.error) return toast(`Google Calendar: ${resp.error}`);
          googleToken = resp.access_token;
          toast('Google Calendar conectado nesta sessão.');
        }
      });
      googleTokenClient.requestAccessToken({ prompt: googleToken ? '' : 'consent' });
    } catch { toast('Não consegui carregar o login do Google. Verifique a internet e o Client ID.'); }
  }
  async function googleFetch(path, options = {}) {
    if (!googleToken) throw new Error('conecte o Google Calendar primeiro');
    const response = await fetch(`https://www.googleapis.com/calendar/v3${path}`, {
      ...options,
      headers: { Authorization: `Bearer ${googleToken}`, 'Content-Type': 'application/json', ...(options.headers || {}) }
    });
    if (!response.ok) throw new Error(`Google respondeu HTTP ${response.status}`);
    return response.status === 204 ? null : response.json();
  }
  async function googleSync() {
    try {
      if (!googleToken) return googleConnect();
      const calendarId = encodeURIComponent(state.settings.googleCalendarId || 'primary');
      const timeMin = new Date().toISOString(); const timeMax = new Date(Date.now() + 90 * 86400000).toISOString();
      const data = await googleFetch(`/calendars/${calendarId}/events?singleEvents=true&orderBy=startTime&maxResults=250&timeMin=${encodeURIComponent(timeMin)}&timeMax=${encodeURIComponent(timeMax)}`);
      let imported = 0;
      (data.items || []).forEach((item) => {
        if (state.events.some((e) => e.googleEventId === item.id)) return;
        state.events.unshift({ id: C.uid('event'), title: item.summary || 'Evento do Google', type: 'compromisso', caseId: '', start: item.start?.dateTime || `${item.start?.date}T12:00:00-03:00`, end: item.end?.dateTime || `${item.end?.date}T13:00:00-03:00`, location: item.location || '', description: item.description || '', status: 'agendado', googleEventId: item.id, source: 'Google Calendar' });
        imported++;
      });
      let pushed = 0;
      for (const event of state.events.filter((e) => !e.googleEventId && e.start && new Date(e.start) >= new Date())) {
        const created = await googleFetch(`/calendars/${calendarId}/events`, { method: 'POST', body: JSON.stringify({ summary: event.title, location: event.location || undefined, description: [event.description, caseLabel(event.caseId)].filter(Boolean).join('\n'), start: { dateTime: event.start, timeZone: 'America/Sao_Paulo' }, end: { dateTime: event.end || new Date(new Date(event.start).getTime() + 3600000).toISOString(), timeZone: 'America/Sao_Paulo' } }) });
        event.googleEventId = created.id; pushed++;
      }
      await logSync('Google Calendar', true, `${imported} evento(s) importado(s); ${pushed} enviado(s), sem duplicar pelos IDs já vinculados.`);
      toast('Google Calendar sincronizado.');
    } catch (error) { toast(`Google Calendar: ${error.message}`); }
    render();
  }

  async function sha256(text) {
    if (crypto?.subtle) {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
      return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    return C.hashString(text);
  }
  function showLock() {
    if (!state.settings.pinHash || sessionStorage.getItem('gp-unlocked') === state.settings.pinHash) return false;
    const overlay = document.createElement('div');
    overlay.className = 'lock-screen';
    overlay.innerHTML = `<form class="lock-card" id="lockForm"><img src="icons/icon.svg" width="58" height="58" alt=""><h2>App bloqueado</h2><p class="meta">Digite o PIN local deste aparelho. Ele não é enviado a servidor algum.</p><div class="field"><label>PIN</label><input class="input pin-input" name="pin" type="password" inputmode="numeric" autocomplete="current-password" required autofocus></div><p class="meta" id="lockError"></p><button class="button primary" style="width:100%" type="submit">Desbloquear</button></form>`;
    document.body.appendChild(overlay);
    $('#lockForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const pin = new FormData(event.target).get('pin');
      const hash = await sha256(`${state.settings.pinSalt}:${pin}`);
      if (hash === state.settings.pinHash) { sessionStorage.setItem('gp-unlocked', hash); overlay.remove(); render(); }
      else $('#lockError').textContent = 'PIN incorreto.';
    });
    return true;
  }
  function openPinForm(remove = false) {
    openModal(remove ? 'Remover PIN local' : 'PIN local do aparelho', `<div class="notice">O PIN fica somente neste aparelho, guardado como resumo criptográfico. Ele não é senha de servidor e não sincroniza entre aparelhos.</div>
      <div class="form-grid" style="margin-top:14px">${state.settings.pinHash ? field('currentPin', 'PIN atual', '', 'password') : ''}${remove ? '' : `${field('newPin', 'Novo PIN (mínimo 4 dígitos)', '', 'password')}${field('confirmPin', 'Confirmar PIN', '', 'password')}`}</div>`, async (form) => {
      const data = formDataObject(form);
      if (state.settings.pinHash) {
        const currentHash = await sha256(`${state.settings.pinSalt}:${data.currentPin || ''}`);
        if (currentHash !== state.settings.pinHash) { toast('PIN atual incorreto.'); return false; }
      }
      if (remove) {
        state.settings.pinSalt = ''; state.settings.pinHash = ''; sessionStorage.removeItem('gp-unlocked');
      } else {
        if (String(data.newPin || '').length < 4) { toast('Use pelo menos 4 dígitos/caracteres.'); return false; }
        if (data.newPin !== data.confirmPin) { toast('A confirmação não confere.'); return false; }
        state.settings.pinSalt = C.uid('salt');
        state.settings.pinHash = await sha256(`${state.settings.pinSalt}:${data.newPin}`);
        sessionStorage.setItem('gp-unlocked', state.settings.pinHash);
      }
      await save(remove ? 'PIN removido.' : 'PIN local ativado neste aparelho.');
      render(); return true;
    }, remove ? 'Remover' : 'Salvar PIN');
  }

  function bindViewEvents() {
    const caseSearch = $('#caseSearch'); if (caseSearch) caseSearch.addEventListener('input', (e) => { filters.caseSearch = e.target.value; render(); const el = $('#caseSearch'); el.focus(); el.setSelectionRange(el.value.length, el.value.length); });
    const caseStatus = $('#caseStatus'); if (caseStatus) caseStatus.addEventListener('change', (e) => { filters.caseStatus = e.target.value; render(); });
    const caseTribunal = $('#caseTribunal'); if (caseTribunal) caseTribunal.addEventListener('change', (e) => { filters.caseTribunal = e.target.value; render(); });
    const pubSearch = $('#pubSearch'); if (pubSearch) pubSearch.addEventListener('input', (e) => { filters.pubSearch = e.target.value; render(); const el = $('#pubSearch'); el.focus(); el.setSelectionRange(el.value.length, el.value.length); });
    const financeStatus = $('#financeStatus'); if (financeStatus) financeStatus.addEventListener('change', (e) => { filters.financeStatus = e.target.value; render(); });
    const profileForm = $('#profileForm');
    if (profileForm) profileForm.addEventListener('submit', async (e) => { e.preventDefault(); state.profile = { ...state.profile, ...formDataObject(profileForm) }; await save('Perfil salvo.'); render(); });
    const settingsForm = $('#settingsForm');
    if (settingsForm) settingsForm.addEventListener('submit', async (e) => { e.preventDefault(); const data = formDataObject(settingsForm); state.settings = { ...state.settings, ...data, djenDays: Number(data.djenDays) || 30 }; await save('Integrações salvas neste aparelho.'); render(); });
  }

  document.addEventListener('click', async (event) => {
    const viewButton = event.target.closest('[data-view]');
    if (viewButton) return setView(viewButton.dataset.view);
    const newButton = event.target.closest('[data-new]');
    if (newButton) return openForm(newButton.dataset.new);
    const editButton = event.target.closest('[data-edit]');
    if (editButton) { const [collection, id] = editButton.dataset.edit.split(':'); return openForm(collection, id); }
    const deleteButton = event.target.closest('[data-delete]');
    if (deleteButton) {
      const [collection, id] = deleteButton.dataset.delete.split(':');
      if (!confirm('Excluir este registro deste aparelho?')) return;
      state[collection] = state[collection].filter((x) => x.id !== id);
      await save('Registro excluído.'); render(); return;
    }
    const memoryButton = event.target.closest('[data-memory]');
    if (memoryButton) return showMemory(memoryButton.dataset.memory);
    const reviewButton = event.target.closest('[data-review-pub]');
    if (reviewButton) return reviewPublication(reviewButton.dataset.reviewPub);
    const readButton = event.target.closest('[data-toggle-read]');
    if (readButton) { const pub = state.publications.find((p) => p.id === readButton.dataset.toggleRead); if (pub) pub.read = !pub.read; await save(); render(); return; }
    const taskButton = event.target.closest('[data-complete-task]');
    if (taskButton) { const task = state.tasks.find((t) => t.id === taskButton.dataset.completeTask); if (task) task.status = 'concluída'; await save('Tarefa concluída.'); render(); return; }
    const deadlineFor = event.target.closest('[data-new-deadline-for]');
    if (deadlineFor) return openForm('deadlines', null, { caseId: deadlineFor.dataset.newDeadlineFor });
    const datajudButton = event.target.closest('[data-datajud]');
    if (datajudButton) return syncDataJud(datajudButton.dataset.datajud);
    const actionButton = event.target.closest('[data-action]');
    if (!actionButton) return;
    const action = actionButton.dataset.action;
    if (action === 'sync-djen') syncDJEN();
    if (action === 'backup') backup();
    if (action === 'restore') chooseFile('application/json,.json', restoreBackup);
    if (action === 'export-csv-cases') exportCasesCSV();
    if (action === 'import-csv-cases') chooseFile('text/csv,.csv', importCasesCSV);
    if (action === 'export-csv-financial') exportFinancialCSV();
    if (action === 'export-ics') download('agenda-processos.ics', C.buildICS(agendaICSItems()), 'text/calendar;charset=utf-8');
    if (action === 'import-ics') chooseFile('text/calendar,.ics', async (file) => {
      const imported = C.parseICS(await file.text()).filter((ev) => !state.events.some((x) => x.externalId && x.externalId === ev.externalId));
      state.events.unshift(...imported); await save(`${imported.length} evento(s) ICS importado(s).`); render();
    });
    if (action === 'google-connect') googleConnect();
    if (action === 'google-sync') googleSync();
    if (action === 'set-pin') openPinForm(false);
    if (action === 'remove-pin') openPinForm(true);
    if (action === 'lock-now') { sessionStorage.removeItem('gp-unlocked'); showLock(); }
    if (action === 'print') window.print();
    if (action === 'reset') {
      if (!confirm('Apagar todos os dados locais deste aparelho? Faça backup antes.')) return;
      if (!confirm('Confirmar exclusão definitiva dos dados locais?')) return;
      state = defaultState(); sessionStorage.removeItem('gp-unlocked'); await save('Dados locais apagados.'); render();
    }
  });

  $('#modalForm').addEventListener('submit', async (event) => {
    const submitter = event.submitter;
    if (!submitter || submitter.value === 'cancel') return;
    event.preventDefault();
    if (modalHandler) {
      const ok = await modalHandler(event.target);
      if (ok !== false) closeModal();
    } else closeModal();
  });
  $('#quickAddButton').addEventListener('click', () => {
    const map = { cases: 'cases', clients: 'clients', deadlines: 'deadlines', agenda: 'events', tasks: 'tasks', publications: 'publications', movements: 'movements', documents: 'documents', financial: 'financial', jurisdictions: 'jurisdictions' };
    openForm(map[currentView] || 'cases');
  });
  $('#menuButton').addEventListener('click', () => { $('.sidebar').classList.add('open'); $('#scrim').classList.remove('hidden'); });
  $('#scrim').addEventListener('click', closeSidebar);
  window.addEventListener('beforeinstallprompt', (event) => { event.preventDefault(); deferredInstall = event; $('#installButton').classList.remove('hidden'); });
  $('#installButton').addEventListener('click', async () => { if (!deferredInstall) return toast('Use o menu do navegador: Instalar app / Adicionar à tela inicial.'); deferredInstall.prompt(); await deferredInstall.userChoice; deferredInstall = null; $('#installButton').classList.add('hidden'); });
  function updateConnection() {
    const badgeEl = $('#connectionBadge');
    badgeEl.textContent = navigator.onLine ? 'Online • dados locais' : 'Offline • dados locais';
    badgeEl.className = `badge ${navigator.onLine ? 'ok' : 'warn'}`;
  }
  window.addEventListener('online', updateConnection);
  window.addEventListener('offline', updateConnection);

  async function init() {
    try { state = mergeState(await storageGet()); } catch { state = defaultState(); }
    updateConnection();
    render();
    showLock();
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      try { await navigator.serviceWorker.register('sw.js'); } catch { /* app continua online */ }
    }
  }
  init();
})();
