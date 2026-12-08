const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sem armazenamento */ } },
};

let profiles = [];
let id = null;       // perfil aberto
let p = null;        // perfil em edição (cópia na tela)
let dirty = false;
let saving = null;
const MODES = [['base', 'Normal (base para a IA)'], ['instant', 'Instantânea (sem IA)'], ['fixed', 'Fixa (palavra por palavra)']];

/* ───────── servidor ───────── */
async function api(path, method = 'GET', body) {
  const r = await fetch('/api' + path, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `Erro ${r.status}`);
  return data;
}
function showMsg(text, ok = false) {
  const box = $('msgs');
  if (!text) return box.replaceChildren();
  const d = document.createElement('div');
  if (ok) d.className = 'note';
  d.textContent = text;
  box.replaceChildren(d);
  if (ok) setTimeout(() => { if (box.firstChild === d) box.replaceChildren(); }, 3500);
}

/* ───────── estado salvo / não salvo ───────── */
function setSave(state, text) {
  $('saveDot').className = 'dot ' + (state || '');
  $('saveTxt').textContent = text;
}
function touch() {
  dirty = true;
  setSave('warn', 'alterações não salvas');
  clearTimeout(touch.t);
  touch.t = setTimeout(save, 2500); // salva sozinho depois de 2,5 s parado
}
async function save() {
  if (!p || !dirty) return;
  clearTimeout(touch.t);
  if (saving) return saving.then(save);
  setSave('warn', 'salvando…');
  saving = api(`/profiles/${id}`, 'PUT', { profile: p })
    .then(({ profile }) => { dirty = false; p.updatedAt = profile.updatedAt; setSave('ok', 'salvo'); refreshList(); })
    .catch((e) => { setSave('err', 'erro ao salvar'); showMsg('Não consegui salvar: ' + e.message); })
    .finally(() => { saving = null; });
  return saving;
}

/* ───────── lista de perfis ───────── */
async function refreshList(select) {
  ({ profiles } = await api('/profiles'));
  const sel = $('profileSel');
  sel.replaceChildren(...profiles.map((x) => { const o = document.createElement('option'); o.value = x.id; o.textContent = x.name + (x.role ? ` · ${x.role}` : ''); return o; }));
  if (select || id) sel.value = select || id;
}
async function openProfile(pid) {
  await save();
  const { profile } = await api(`/profiles/${pid}`);
  id = pid; p = profile; dirty = false;
  store.set('agente.profile', id);
  $('profileSel').value = id;
  $('welcome').hidden = true; $('editor').hidden = false;
  fillForm();
  setSave('ok', 'salvo');
  $('goLive').href = '/';
}
async function boot() {
  try {
    const cfg = await api('/config');
    $('modelHint').textContent = `Modelo da preparação: ${cfg.prepModel}. Muda em PREP_MODEL no arquivo .env.`;
    if (!cfg.hasKey) showMsg('Falta GEMINI_API_KEY no arquivo .env: dá para escrever e salvar, mas os botões de IA só funcionam com a chave.');
  } catch { /* sem config */ }
  await refreshList();
  if (!profiles.length) { $('welcome').hidden = false; $('editor').hidden = true; setSave('', 'sem perfil'); return; }
  const want = store.get('agente.profile', null);
  await openProfile(profiles.some((x) => x.id === want) ? want : profiles[0].id);
  const tab = location.hash.slice(1);
  if (tab) selectTab(tab);
}

/* ───────── formulário ───────── */
const wc = (t) => (String(t).trim() ? String(t).trim().split(/\s+/).length : 0);
function fillForm() {
  $('fName').value = p.name === 'Sem nome' ? '' : p.name;
  $('fLanguage').value = p.language; $('fLevel').value = p.level; $('fRole').value = p.role;
  $('fAbout').value = p.about; $('fJob').value = p.job; $('fRules').value = p.rules; $('fMemory').value = p.memory;
  $('fAsk').value = p.askThem.join('\n'); $('fVocab').value = p.vocabulary.join(', ');
  counts();
  renderAnswers();
  $('reviewOut').replaceChildren();
}
function counts() {
  $('aboutCount').textContent = p.about ? `${wc(p.about)} palavras` : '';
  $('jobCount').textContent = p.job ? `${wc(p.job)} palavras` : '';
  $('memCount').textContent = p.memory ? `${wc(p.memory)} palavras` : '';
  $('ansCount').textContent = `${p.answers.length} respostas · ${p.answers.filter((a) => a.mode === 'fixed' && !a.text).length} fixas para preencher`;
}
function bind(el, key, fn) {
  $(el).addEventListener('input', () => { p[key] = fn ? fn($(el).value) : $(el).value; counts(); touch(); });
}
bind('fName', 'name'); bind('fLanguage', 'language'); bind('fLevel', 'level'); bind('fRole', 'role');
bind('fAbout', 'about'); bind('fJob', 'job'); bind('fRules', 'rules'); bind('fMemory', 'memory');
bind('fAsk', 'askThem', (v) => v.split('\n').map((x) => x.trim()).filter(Boolean));
bind('fVocab', 'vocabulary', (v) => v.split(/[,\n]/).map((x) => x.trim()).filter(Boolean));
$('fName').addEventListener('change', () => refreshList());

$('fFile').onchange = async (e) => {
  const f = e.target.files?.[0];
  if (!f) return;
  if (f.size > 1_000_000) return showMsg('Arquivo grande demais para texto (limite 1 MB).');
  const text = await f.text();
  p.about = p.about.trim() ? p.about.trimEnd() + '\n\n' + text : text;
  $('fAbout').value = p.about; counts(); touch();
  e.target.value = '';
  showMsg(`"${f.name}" adicionado ao final das suas informações.`, true);
};

/* ───────── abas ───────── */
function selectTab(name) {
  const tabs = [...document.querySelectorAll('.tabs [role=tab]')];
  if (!tabs.some((t) => t.dataset.tab === name)) return;
  tabs.forEach((t) => t.setAttribute('aria-selected', String(t.dataset.tab === name)));
  document.querySelectorAll('.panel').forEach((x) => { x.hidden = x.dataset.panel !== name; });
  history.replaceState(null, '', '#' + name);
}
document.querySelector('.tabs').addEventListener('click', (e) => { const t = e.target.closest('[role=tab]'); if (t) selectTab(t.dataset.tab); });

/* ───────── perfis: novo, excluir, trocar ───────── */
$('profileSel').onchange = (e) => openProfile(e.target.value).catch((err) => showMsg(err.message));
async function create(name, example) {
  try {
    const { profile } = await api('/profiles', 'POST', { name, example });
    await refreshList(profile.id);
    await openProfile(profile.id);
    if (!example) selectTab('info');
  } catch (e) { showMsg(e.message); }
}
$('btnNew').onclick = () => {
  const name = prompt('Nome do novo perfil (pode ser você ou uma vaga, ex.: "Maria" ou "Maria · Empresa X"):');
  if (name && name.trim()) create(name.trim(), false);
};
$('btnDel').onclick = async () => {
  if (!p || !confirm(`Excluir o perfil "${p.name}"? Ele vai para perfis/_lixeira e dá para recuperar copiando a pasta de volta.`)) return;
  try {
    await api(`/profiles/${id}`, 'DELETE', {});
    dirty = false; id = null; p = null;
    await refreshList();
    if (profiles.length) await openProfile(profiles[0].id); else { $('editor').hidden = true; $('welcome').hidden = false; setSave('', 'sem perfil'); }
  } catch (e) { showMsg(e.message); }
};
$('welcomeForm').onsubmit = (e) => { e.preventDefault(); create($('welcomeName').value.trim() || 'Meu perfil', false); };
$('welcomeExample').onclick = () => create('', true);
$('btnSave').onclick = async () => { dirty = true; await save(); };
document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); dirty = true; save(); } });
addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

/* ───────── IA ───────── */
async function ai(kind, button, statusEl, label) {
  if (!p) return;
  button.disabled = true;
  statusEl.className = 'status busy';
  statusEl.textContent = label;
  const t0 = Date.now();
  const tick = setInterval(() => { statusEl.textContent = `${label} ${Math.round((Date.now() - t0) / 1000)} s`; }, 1000);
  try {
    return await api(`/profiles/${id}/prep/${kind}`, 'POST', { profile: p });
  } catch (e) {
    statusEl.className = 'status err';
    statusEl.textContent = e.message;
    return null;
  } finally {
    clearInterval(tick);
    button.disabled = false;
  }
}
const done = (el, text) => { el.className = 'status ok'; el.textContent = text; };

$('btnMemory').onclick = async () => {
  if (!p.about.trim()) return showMsg('Escreva primeiro as suas informações (aba 1).');
  const r = await ai('memory', $('btnMemory'), $('memStatus'), 'Organizando…');
  if (!r) return;
  p.memory = r.memory; $('fMemory').value = r.memory; counts(); touch();
  done($('memStatus'), `Pronto (${r.model}). Leia e corrija o que precisar.`);
};

$('btnGen').onclick = async () => {
  if (!(p.memory || p.about).trim()) return showMsg('Escreva primeiro as suas informações (aba 1) ou gere a memória (aba 4).');
  const r = await ai('answers', $('btnGen'), $('genStatus'), 'Escrevendo as respostas…');
  if (!r) return;
  // Mescla: o que você já tem (mesmo título) fica; só entram as novas.
  const key = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const have = new Set(p.answers.map((a) => key(a.title)));
  const fresh = r.answers.filter((a) => !have.has(key(a.title)));
  const ids = new Set(p.answers.map((a) => a.id));
  for (const a of fresh) { let n = a.id; while (ids.has(n)) n += '-2'; a.id = n; ids.add(n); }
  p.answers.push(...fresh);
  if (!p.askThem.length && r.askThem?.length) { p.askThem = r.askThem; $('fAsk').value = p.askThem.join('\n'); }
  if (r.vocabulary?.length) {
    const cur = new Set(p.vocabulary.map((v) => v.toLowerCase()));
    p.vocabulary.push(...r.vocabulary.filter((v) => !cur.has(v.toLowerCase())));
    $('fVocab').value = p.vocabulary.join(', ');
  }
  counts(); renderAnswers(); touch();
  done($('genStatus'), `${fresh.length} respostas novas (${r.model}). Leia cada uma em voz alta e ajuste.`);
};

$('btnReview').onclick = async () => {
  const r = await ai('review', $('btnReview'), $('revStatus'), 'Revisando…');
  if (!r) return;
  done($('revStatus'), `Pronto (${r.model}).`);
  const out = [];
  if (r.summary) { const s = document.createElement('div'); s.className = 'sum'; s.textContent = r.summary; out.push(s); }
  for (const it of r.items) {
    const d = document.createElement('div'); d.className = 'rv'; d.dataset.sev = it.severity;
    const tag = document.createElement('div'); tag.className = 'tag'; tag.textContent = `${it.severity} · ${it.area}`;
    const pr = document.createElement('div'); pr.className = 'p'; pr.textContent = it.problem;
    const f = document.createElement('div'); f.className = 'f';
    const b = document.createElement('b'); b.textContent = 'O que fazer: ';
    f.append(b, document.createTextNode(it.fix));
    d.append(tag, pr, f); out.push(d);
  }
  if (!r.items.length) { const s = document.createElement('div'); s.className = 'sum'; s.textContent = 'Nenhum problema encontrado. Leia as respostas em voz alta mesmo assim.'; out.push(s); }
  $('reviewOut').replaceChildren(...out);
};

/* ───────── respostas ───────── */
function renderAnswers() {
  const list = $('answerList');
  list.replaceChildren(...p.answers.map((a, i) => card(a, i)));
  if (!p.answers.length) {
    const d = document.createElement('div'); d.className = 'card hint';
    d.textContent = 'Ainda não há respostas. Use "Gerar respostas com IA" ou "+ Nova resposta".';
    list.append(d);
  }
}
function card(a, i) {
  const c = document.createElement('div');
  c.className = 'card ans';
  const sync = () => {
    const n = wc(a.text);
    wcEl.textContent = `${n} palavras`; wcEl.classList.toggle('long', n > 95);
    c.classList.toggle('empty-fixed', a.mode === 'fixed' && !a.text.trim());
    badge.hidden = !(a.mode === 'fixed' && !a.text.trim());
    counts();
  };
  const head = document.createElement('div'); head.className = 'ans-head';
  const title = document.createElement('input'); title.type = 'text'; title.value = a.title; title.maxLength = 200; title.setAttribute('aria-label', 'Pergunta');
  title.oninput = () => { a.title = title.value; touch(); };
  const mode = document.createElement('select'); mode.className = 'sel'; mode.setAttribute('aria-label', 'Tipo');
  for (const [v, l] of MODES) { const o = document.createElement('option'); o.value = v; o.textContent = l; mode.append(o); }
  mode.value = a.mode;
  mode.onchange = () => { a.mode = mode.value; sync(); touch(); };
  const badge = document.createElement('span'); badge.className = 'badge'; badge.textContent = 'ESCREVA VOCÊ';
  head.append(title, mode, badge);

  const grid = document.createElement('div'); grid.className = 'ans-grid';
  const txt = document.createElement('textarea'); txt.className = 'txt'; txt.value = a.text; txt.spellcheck = false;
  txt.placeholder = a.mode === 'fixed' ? 'Escreva EXATAMENTE o que você quer dizer sobre este tema (ex.: a sua faixa salarial, as suas horas). O agente nunca inventa isto.' : 'Resposta falada, em primeira pessoa. Linha 1: a frase de abertura. Depois, um parágrafo.';
  txt.oninput = () => { a.text = txt.value; sync(); touch(); };
  const trg = document.createElement('textarea'); trg.className = 'trg'; trg.value = a.triggers.join('\n'); trg.spellcheck = false;
  trg.placeholder = 'Gatilhos (uma regex por linha), ex.:\n\\bweakness(es)?\\b';
  trg.title = 'Expressões regulares (sem barras, sem flags; não diferenciam maiúsculas). Servem para reconhecer a pergunta nos modos Instantânea e Fixa.';
  trg.oninput = () => { a.triggers = trg.value.split('\n').map((x) => x.trim()).filter(Boolean); touch(); };
  grid.append(txt, trg);

  const foot = document.createElement('div'); foot.className = 'ans-foot';
  const wcEl = document.createElement('span'); wcEl.className = 'wc';
  const del = document.createElement('button'); del.type = 'button'; del.className = 'btn ghost mini danger-text'; del.textContent = 'Excluir';
  del.onclick = () => { if (confirm(`Excluir a resposta "${a.title}"?`)) { p.answers.splice(p.answers.indexOf(a), 1); renderAnswers(); counts(); touch(); } };
  foot.append(wcEl, del);
  c.append(head, grid, foot);
  sync();
  return c;
}
$('btnAdd').onclick = () => {
  p.answers.unshift({ id: 'nova-' + Date.now().toString(36), title: '', triggers: [], text: '', mode: 'base', topic: false });
  renderAnswers(); counts(); touch();
  $('answerList').querySelector('input')?.focus();
};

/* Teste de gatilhos: mostra o que apareceria na hora (instantânea ou fixa) para uma pergunta. */
$('testForm').onsubmit = (e) => {
  e.preventDefault();
  const q = $('testQ').value.trim();
  const out = $('testOut');
  if (!q) return;
  const hits = p.answers.filter((a) => a.mode !== 'base' && a.text && a.triggers.some((t) => { try { return new RegExp(t, 'i').test(q); } catch { return false; } }));
  const fixedEmpty = p.answers.filter((a) => a.mode === 'fixed' && !a.text && a.triggers.some((t) => { try { return new RegExp(t, 'i').test(q); } catch { return false; } }));
  if (hits.length === 1) { out.className = 'status ok'; out.textContent = `Aparece na hora: "${hits[0].title}" (${hits[0].mode === 'fixed' ? 'fixa' : 'instantânea'}).`; }
  else if (hits.length > 1) { out.className = 'status err'; out.textContent = `Ambíguo: ${hits.map((h) => `"${h.title}"`).join(' e ')}. O agente chamaria a IA. Deixe os gatilhos mais específicos.`; }
  else if (fixedEmpty.length) { out.className = 'status err'; out.textContent = `Tema só seu sem resposta escrita: "${fixedEmpty[0].title}". O agente mostrará "Tema só seu".`; }
  else { out.className = 'status'; out.textContent = 'Nenhuma resposta instantânea. A IA responde usando a memória e as respostas "Normal".'; }
};

boot().catch((e) => showMsg('Não consegui falar com o servidor: ' + e.message));
