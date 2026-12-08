const $ = (id) => document.getElementById(id);
const el = {
  answer: $('answer'), question: $('question'), transcript: $('transcript'), timing: $('timing'),
  msgs: $('msgs'), dotWs: $('dotWs'), wsTxt: $('wsTxt'), dotLive: $('dotLive'), liveTxt: $('liveTxt'),
  lvl: $('lvl'), prevCard: $('prevCard'), prev: $('prev'), btnCapture: $('btnCapture'), auto: $('auto'), typed: $('typed'),
  fsVal: $('fsVal'), answerCard: $('answerCard'),
  shot: $('shot'), btnScreen: $('btnScreen'), autoScreen: $('autoScreen'),
};
// Os blocos da resposta podem ir para a janelinha (outro documento): por isso guardamos as referências agora.
const floatZone = $('floatZone');
const mainHome = floatZone.parentNode;
const mainAnchor = floatZone.nextSibling;
const emptyHtml = el.answer.innerHTML; // estado vazio (ícone + instrução)
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sem armazenamento */ } },
};

let ws;
let capture = null; // { stream, ctx, node }
let currentId = 0;
let answerText = '';
let streaming = false;
// Uma resposta nova só vira a principal se não for "(listening)". Enquanto decide, a atual continua na tela.
let pending = null;          // { id, q, text, state: 'wait' | 'commit' | 'ignore' }
let current = { q: '', a: '' };
let pipWin = null;
let locked = false;          // "Travar": a resposta na tela não muda; as novas ficam guardadas
let held = null;             // { q, a } última resposta nova guardada enquanto travado
let fsBase = Math.min(34, Math.max(15, Number(store.get('agente.fs', 21)) || 21));

/* ───────── pequenos ajudantes de interface ───────── */
function setThinking(on) { floatZone.classList.toggle('thinking', on); }
function setTiming(text, speed) {
  el.timing.textContent = text || '';
  if (speed) el.timing.dataset.speed = speed; else delete el.timing.dataset.speed;
}
function setDot(dot, cls) { dot.className = 'dot ' + (cls || ''); }
function showMsg(text, note = false) {
  const p = document.createElement('div');
  if (note) p.className = 'note';
  p.textContent = text;
  el.msgs.replaceChildren(p);
}
function showIdle() {
  streaming = false;
  delete el.answerCard.dataset.flag;
  el.answer.className = 'idle';
  el.answer.innerHTML = emptyHtml;
}
function speedOf(ms) { return ms < 1400 ? 'fast' : ms < 2500 ? 'ok' : 'slow'; }

function applyFs() {
  document.documentElement.style.setProperty('--fsm', fsBase + 'px');
  el.fsVal.textContent = fsBase;
  store.set('agente.fs', fsBase);
  fitAnswer();
}
function bumpFs(d) { fsBase = Math.min(34, Math.max(15, fsBase + d)); applyFs(); }

/* ───────── resposta atual e anterior ───────── */
function renderPrev(p) {
  el.prevCard.hidden = !p.a;
  el.prev.replaceChildren();
  const q = document.createElement('b');
  q.textContent = p.q.length > 140 ? p.q.slice(0, 140) + '…' : p.q;
  el.prev.append(q, document.createTextNode(plain(p.a).trim()));
}

function decidePending(final = false) {
  if (!pending || pending.state !== 'wait') return;
  const t = pending.text.trim().toLowerCase();
  if (!t) return;
  const L = '(listening)';
  if (t.startsWith(L)) {
    pending.state = 'ignore';
    setThinking(false);
    setTiming('ignorado: não era pergunta');
    return;
  }
  if (!final && t.length < L.length && L.startsWith(t)) return; // pode virar "(listening)": espera mais um pouco
  pending.state = 'commit';
  setThinking(false);
  if (locked) { pending.held = true; setTiming('nova resposta sendo guardada…', 'busy'); return; }
  setTiming('escrevendo…', 'busy');
  if (current.a) renderPrev(current);
  current = { q: pending.q, a: '' };
  el.question.textContent = pending.q;
  showShot(!!pending.screen);
  el.msgs.replaceChildren();
  if (!reduceMotion) {
    el.answer.animate(
      { opacity: [0, 1], transform: ['translateY(8px)', 'none'] },
      { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' },
    );
  }
}

/* Avisos: "⚠ Use your own prepared answer." (tema só da pessoa) e "⚠ …" (lacuna: não afirmar o que ele não fez). */
function flagBox(kind) {
  const box = document.createElement('div');
  box.className = 'flag';
  box.dataset.kind = kind; // atributo, não classe: ".gap" já é a pausa longa
  const b = document.createElement('strong');
  b.textContent = kind === 'own' ? '⚠ Tema só seu' : '⚠ Lacuna';
  box.append(b, document.createTextNode(kind === 'own'
    ? ' Responda com a sua resposta preparada (horas, salário, prazo, autorização).'
    : ' Diga só o que você já fez e o que aprenderia. Não afirme o que não tem.'));
  return box;
}

function renderAnswer() {
  let t = answerText.replace(/\s+on (?:the )?record\b/gi, ''); // jargão interno que não se fala em voz alta
  // Blocos de código (``` ... ```) saem do texto falado e aparecem à parte, em fonte fixa.
  const codes = [];
  t = t.replace(/```[^\n]*\n?([\s\S]*?)(?:```|$)/g, (m, c) => { codes.push(c.replace(/\n+$/, '')); return ''; }).replace(/`{1,3}[a-z]*$/i, '');
  const own = /^\s*⚠\s*Use\b/i.test(t) || /^\s*⚠[^\n]*prepared answer/i.test(t);
  const gap = !own && /^\s*⚠/.test(t);
  t = t.replace(/^\s*⚠\s*/, '');
  const flag = own ? 'own' : gap ? 'gap' : '';
  if (flag) el.answerCard.dataset.flag = flag; else delete el.answerCard.dataset.flag;
  if (own) { el.answer.className = ''; el.answer.replaceChildren(flagBox('own')); return; }
  if (!t.trim()) { el.answer.className = ''; el.answer.replaceChildren(...(gap ? [flagBox('gap')] : []), document.createTextNode('…')); return; }
  el.answer.className = '';
  if (/^\(listening\)/i.test(t.trim())) { el.answer.className = 'idle'; el.answer.textContent = '(ouvindo)'; return; }
  // Rede de segurança: sem marcadores de tópico; abertura em destaque; o resto vira um parágrafo corrido.
  const clean = t.replace(/^[ \t]*(?:[-•*]|\d+[.)])[ \t]+/gm, '').replace(/^\s+/, '');
  let head; let rest;
  const nl = clean.indexOf('\n');
  if (nl !== -1) {
    head = clean.slice(0, nl);
    rest = clean.slice(nl + 1);
  } else {
    const m = clean.match(/^(.{8,}?[.!?])\s+([\s\S]*)$/); // primeira frase completa
    head = m ? m[1] : clean;
    rest = m ? m[2] : '';
  }
  rest = rest.replace(/\s*\n+\s*/g, ' ').trim();
  el.answer.replaceChildren();
  const first = document.createElement('span');
  first.className = 'first';
  first.append(markup(head));
  if (gap) el.answer.append(flagBox('gap'));
  el.answer.append(first);
  // Resposta longa sem pausas longas vira um bloco difícil de ler: um parágrafo por frase.
  if (rest.length > 220 && !/(^|\s)\/\/(?=\s|$)/.test(rest)) {
    const parts = rest.split(/(?<=[.!?])\s+(?=[A-ZÀ-Ú¿¡])/);
    parts.forEach((p, i) => {
      el.answer.append(markup(p));
      if (i < parts.length - 1) { const g = document.createElement('span'); g.className = 'gap'; el.answer.append(g); }
    });
  } else {
    el.answer.append(markup(rest));
  }
  for (const c of codes) {
    if (!c.trim()) continue;
    const pre = document.createElement('pre');
    pre.className = 'code';
    pre.textContent = c;
    el.answer.append(pre);
  }
  el.answer.classList.toggle('streaming', streaming);
}

/* Marcas de fala (não são lidas em voz alta):
   " / " respira · " // " pausa longa, olha a câmera · "…" pausa para pensar · *palavra* ênfase. */
function markup(text) {
  const frag = document.createDocumentFragment();
  // Às vezes o modelo esquece as marcas: põe ao menos a respirada curta antes de "and", "but", "so", "which"...
  if (!/(^|\s)\/\/?(?=\s|$)/.test(text)) text = text.replace(/,\s+(?=(?:and|but|so|which|because|like|instead|mas|porque|pero|y|e)\b)/gi, ', / ');
  const re = /(^|\s)(\/\/|\/)(?=\s|$)|\*([^*\n]{1,40})\*|…/g;
  let last = 0; let m;
  const add = (node) => frag.append(node);
  const span = (cls, txt = '') => { const s = document.createElement('span'); s.className = cls; s.textContent = txt; s.setAttribute('aria-hidden', cls === 'st' ? 'false' : 'true'); return s; };
  while ((m = re.exec(text))) {
    if (m.index > last) add(document.createTextNode(text.slice(last, m.index)));
    if (m[2] === '/') { add(document.createTextNode(m[1] ? ' ' : '')); add(span('pz')); }
    else if (m[2] === '//') { add(document.createTextNode(m[1] ? ' ' : '')); add(span('pz long', '⏸')); add(span('gap')); }
    else if (m[3] != null) { const s = document.createElement('em'); s.className = 'st'; s.textContent = m[3]; add(s); }
    else add(span('think', '…'));
    last = re.lastIndex;
    if (m[2]) { while (text[last] === ' ') last++; re.lastIndex = last; }
  }
  let tail = text.slice(last);
  if (streaming) tail = tail.replace(/\*[^*\n]*$/, ''); // ênfase ainda sendo escrita
  if (tail) add(document.createTextNode(tail));
  return frag;
}

// Versão sem marcas, para o cartão "Anterior".
const plain = (t) => t.replace(/```[\s\S]*?(?:```|$)/g, ' [código] ').replace(/^\s*⚠\s*(?:Use your own prepared answer\.?)?\s*/i, '').replace(/(^|\s)\/\/?(?=\s|$)/g, ' ').replace(/\*([^*\n]+)\*/g, '$1').replace(/[ \t]{2,}/g, ' ');

/* ───────── conexão com o servidor ───────── */
function connect() {
  ws = new WebSocket(`ws://${location.host}/ws`);
  ws.binaryType = 'arraybuffer';
  ws.onopen = () => {
    setDot(el.dotWs, 'ok'); el.wsTxt.textContent = 'servidor ok';
    ws.send(JSON.stringify({ type: 'auto', value: el.auto.checked }));
    if (profileId) ws.send(JSON.stringify({ type: 'profile', id: profileId }));
  };
  ws.onclose = () => { setDot(el.dotWs, 'err'); el.wsTxt.textContent = 'servidor desconectado'; setTimeout(connect, 1000); };
  ws.onmessage = (ev) => handle(JSON.parse(ev.data));
}

function handle(m) {
  switch (m.type) {
    case 'hello':
      if (!m.hasKey) showMsg('Falta GEMINI_API_KEY no arquivo .env. Crie o arquivo (veja .env.example) e reinicie o servidor.');
      el.wsTxt.textContent = `servidor ok · ${m.answerModel}`;
      break;
    case 'profile':
      renderAsks(m.askThem || []);
      if (!m.id) showMsg('Nenhum perfil escolhido. Clique em "Preparar" para criar o seu e guardar as suas informações.');
      else if (!m.answers) showMsg(`Perfil "${m.name}" sem respostas prontas ainda. Funciona, mas fica melhor depois de "Preparar".`, true);
      break;
    case 'status':
      document.body.dataset.live = m.live;
      if (m.live === 'listening') { setDot(el.dotLive, 'live'); el.liveTxt.textContent = 'ouvindo a chamada'; }
      else if (m.live === 'connecting') { setDot(el.dotLive, 'warn'); el.liveTxt.textContent = 'conectando…'; if (m.note) showMsg(m.note, true); }
      else { setDot(el.dotLive, ''); el.liveTxt.textContent = 'áudio desligado'; }
      break;
    case 'ignored':
      setTiming(`ignorado: "${m.text}"`);
      break;
    case 'transcript':
      el.transcript.textContent = m.text || '–';
      el.transcript.classList.toggle('partial', !!m.partial);
      el.transcript.scrollTop = el.transcript.scrollHeight;
      break;
    case 'answer_start':
      currentId = m.id;
      pending = { id: m.id, q: m.question, text: '', state: 'wait', screen: !!m.screen };
      setThinking(true);               // a resposta atual continua visível, esmaecida
      setTiming('pensando…', 'busy');
      break;
    case 'answer_delta':
      if (m.id !== currentId || !pending) return;
      pending.text += m.text;
      if (pending.state === 'wait') decidePending();
      if (pending.state === 'commit' && !pending.held) {
        streaming = true;
        answerText = pending.text; current.a = pending.text; renderAnswer();
      }
      break;
    case 'answer_end':
      if (m.id !== currentId || !pending) return;
      streaming = false;
      setThinking(false);
      if (m.text) { // texto exato de uma resposta fixa
        pending.text = m.text;
        if (pending.state === 'commit' && !pending.held) { answerText = m.text; current.a = m.text; }
      }
      if (pending.state === 'wait') {
        decidePending(true);
        if (pending.state === 'commit' && !pending.held) { answerText = pending.text; current.a = pending.text; }
      }
      if (pending.state === 'commit' && pending.held) {
        held = { q: pending.q, a: pending.text };
        setTiming('nova resposta pronta: destrave (T)', 'ok');
        syncLock();
      } else if (pending.state === 'commit') {
        renderAnswer();
        setTiming(m.firstTokenMs != null ? `primeiro texto ${m.firstTokenMs} ms · total ${m.totalMs} ms${m.fallback ? ' · modelo reserva' : ''}` : '', m.firstTokenMs != null ? speedOf(m.firstTokenMs) : '');
      } else if (pending.state === 'wait') {
        setTiming(''); // resposta vazia (erro ou cancelada)
      }
      break;
    case 'error':
      setThinking(false);
      if (m.where === 'answer') answerFailed();
      showMsg(`${m.where === 'live' ? 'Áudio' : m.where === 'answer' ? 'Resposta' : m.where === 'screen' ? 'Tela' : 'Erro'}: ${m.message}`);
      break;
  }
}
/* A falha precisa aparecer na Janelinha: senão a resposta anterior parece ser a da pergunta nova. */
function answerFailed() {
  streaming = false;
  if (pending?.state === 'commit') { // caiu no meio, ou depois de começar a escrever
    if (!pending.held) renderAnswer();
    setTiming('resposta cortada: clique em Agora', 'slow');
  } else if (pending && !locked) {
    if (current.a) renderPrev(current);
    current = { q: '', a: '' };
    answerText = '';
    el.question.textContent = pending.q;
    delete el.answerCard.dataset.flag;
    const box = document.createElement('div');
    box.className = 'flag fail';
    box.textContent = '⚠ O Gemini falhou nesta pergunta. Clique em "Agora" (ou R).';
    el.answer.className = '';
    el.answer.replaceChildren(box);
    setTiming('sem resposta', 'slow');
  } else {
    setTiming('falhou: clique em Agora', 'slow');
  }
  pending = null;
}
window.__agent = { handle }; // gancho para testes

/* ───────── captura do áudio da chamada ───────── */
async function startCapture() {
  let stream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      systemAudio: 'include',
    });
  } catch (e) {
    return showMsg('Captura cancelada ou bloqueada: ' + (e?.message || e));
  }
  if (!stream.getAudioTracks().length) {
    stream.getTracks().forEach((t) => t.stop());
    return showMsg('A captura veio sem áudio. Escolha de novo e marque "compartilhar áudio" (guia ou sistema).');
  }
  // O vídeo fica ligado só para "Ler tela": um <video> solto (fora da página) de onde tiramos quadros sob demanda.
  let video = null;
  const vtrack = stream.getVideoTracks()[0];
  if (vtrack) {
    video = document.createElement('video');
    video.muted = true; video.playsInline = true;
    video.srcObject = new MediaStream([vtrack]);
    video.play().catch(() => {});
  }
  const ctx = new AudioContext({ sampleRate: 16000 });
  await ctx.audioWorklet.addModule('worklet.js');
  const src = ctx.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
  const node = new AudioWorkletNode(ctx, 'pcm16');
  const mute = ctx.createGain(); mute.gain.value = 0;
  node.port.onmessage = (e) => {
    if (ws?.readyState === 1) ws.send(e.data);
    const pcm = new Int16Array(e.data);
    let s = 0; for (let i = 0; i < pcm.length; i += 8) s += pcm[i] * pcm[i];
    el.lvl.style.setProperty('--lvl', Math.min(1, Math.sqrt(s / (pcm.length / 8)) / 4000).toFixed(3));
  };
  src.connect(node); node.connect(mute); mute.connect(ctx.destination);
  stream.getAudioTracks()[0].addEventListener('ended', stopCapture);
  capture = { stream, ctx, node, video };
  el.btnScreen.disabled = !video;
  el.btnCapture.textContent = 'Parar captura';
  el.btnCapture.classList.replace('primary', 'danger');
  ws.send(JSON.stringify({ type: 'start' }));
}

function stopCapture() {
  if (!capture) return;
  capture.stream.getTracks().forEach((t) => t.stop());
  capture.ctx.close();
  capture = null;
  lastSig = lastSentSig = null; stableTicks = 0;
  el.btnScreen.disabled = true;
  el.lvl.style.setProperty('--lvl', '0');
  el.btnCapture.textContent = 'Capturar áudio da chamada';
  el.btnCapture.classList.replace('danger', 'primary');
  if (ws?.readyState === 1) ws.send(JSON.stringify({ type: 'stop' }));
}

/* ───────── ler a tela compartilhada ───────── */
let lastShot = '';       // miniatura do último quadro enviado
let lastSig = null;      // assinatura (cinza 48x27) do quadro anterior
let lastSentSig = null;  // assinatura do último quadro lido
let stableTicks = 0;
let lastScreenAt = 0;
const sigCanvas = document.createElement('canvas');
sigCanvas.width = 48; sigCanvas.height = 27;
const sigCtx = sigCanvas.getContext('2d', { willReadFrequently: true });

function frameReady() { const v = capture?.video; return v && v.videoWidth > 0 && v.readyState >= 2 ? v : null; }
function grabFrame(maxW, quality) {
  const v = frameReady();
  if (!v) return null;
  const k = Math.min(1, maxW / v.videoWidth);
  const c = document.createElement('canvas');
  c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
  c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', quality);
}
function frameSig() {
  const v = frameReady();
  if (!v) return null;
  sigCtx.drawImage(v, 0, 0, 48, 27);
  const d = sigCtx.getImageData(0, 0, 48, 27).data;
  const out = new Uint8Array(48 * 27);
  for (let i = 0; i < out.length; i++) out[i] = (d[i * 4] * 3 + d[i * 4 + 1] * 6 + d[i * 4 + 2]) / 10;
  return out;
}
const sigDiff = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };
function showShot(on) {
  el.shot.hidden = !on || !lastShot;
  if (on && lastShot) el.shot.src = lastShot;
}
function sendScreen() {
  if (!capture) return showMsg('Primeiro clique em "Capturar áudio da chamada" e escolha a tela da chamada.');
  const img = grabFrame(1800, 0.82);
  if (!img) return showMsg('A imagem da tela ainda não chegou. Tente de novo em um segundo.');
  lastShot = grabFrame(360, 0.6) || '';
  lastScreenAt = Date.now();
  lastSentSig = frameSig();
  send({ type: 'screen', image: img });
}
// Leitura automática: quando a tela muda e fica parada ~3 s, lê. Não lê enquanto uma resposta está sendo escrita.
setInterval(() => {
  if (!capture || !el.autoScreen.checked) return;
  const s = frameSig();
  if (!s) return;
  const moved = lastSig && sigDiff(s, lastSig) > 2;
  lastSig = s;
  if (moved) { stableTicks = 0; return; }
  if (++stableTicks < 3) return;
  if (lastSentSig && sigDiff(s, lastSentSig) < 4) return; // nada novo desde a última leitura
  if (Date.now() - lastScreenAt < 8000) return;
  if (streaming || pending?.state === 'wait') return;
  sendScreen();
}, 1000);
el.btnScreen.onclick = sendScreen;
el.autoScreen.checked = !!store.get('agente.autoScreen', false);
el.autoScreen.onchange = () => store.set('agente.autoScreen', el.autoScreen.checked);

/* ───────── botões e atalhos ───────── */
const send = (o) => ws?.readyState === 1 && ws.send(JSON.stringify(o));
function clearAll() {
  send({ type: 'clear' });
  answerText = ''; currentId = 0; pending = null; current = { q: '', a: '' };
  locked = false; held = null; syncLock();
  setThinking(false);
  el.prevCard.hidden = true;
  showIdle();
  showShot(false);
  el.question.textContent = '–'; el.transcript.textContent = '–'; setTiming(''); el.msgs.replaceChildren();
}
/* Travar: mantém a resposta que você está lendo. Perguntas novas continuam sendo respondidas, mas ficam guardadas. */
function syncLock() {
  floatZone.classList.toggle('locked', locked);
  floatZone.querySelectorAll('[data-act="lock"]').forEach((b) => {
    const small = !!b.closest('.pipbar');
    b.setAttribute('aria-pressed', String(locked));
    b.classList.toggle('on', locked);
    b.classList.toggle('has-new', locked && !!held);
    b.textContent = !locked ? 'Travar' : held ? (small ? 'Nova ▸' : 'Nova pronta ▸') : 'Travada';
  });
}
function setLock(on) {
  locked = on;
  if (!locked && held) {
    if (current.a) renderPrev(current);
    current = { q: held.q, a: held.a };
    el.question.textContent = held.q;
    answerText = held.a; streaming = false; renderAnswer();
    setTiming('');
    if (!reduceMotion) el.answer.animate({ opacity: [0, 1], transform: ['translateY(8px)', 'none'] }, { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' });
    held = null;
  }
  syncLock();
}
$('btnCapture').onclick = () => (capture ? stopCapture() : startCapture());
el.auto.onchange = () => send({ type: 'auto', value: el.auto.checked });
$('btnNow').onclick = () => send({ type: 'answer_now' });
$('btnClear').onclick = clearAll;
$('btnFsUp').onclick = () => bumpFs(1);
$('btnFsDown').onclick = () => bumpFs(-1);
$('form').onsubmit = (e) => {
  e.preventDefault();
  const t = el.typed.value.trim();
  if (t) { send({ type: 'ask', text: t }); el.typed.value = ''; }
};
function hotkey(e) {
  if (e.target === el.typed || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'r' || e.key === 'R') send({ type: 'answer_now' });
  else if (e.key === 'l' || e.key === 'L') sendScreen();
  else if (e.key === 't' || e.key === 'T') setLock(!locked);
  else if (e.key === 'Escape') clearAll();
  else if (e.key === '+' || e.key === '=') bumpFs(1);
  else if (e.key === '-' || e.key === '_') bumpFs(-1);
}
document.addEventListener('keydown', hotkey);

/* ───────── janelinha flutuante (Document Picture-in-Picture) ───────── */
function floatAction(act) {
  if (act === 'now') send({ type: 'answer_now' });
  if (act === 'clear') clearAll();
  if (act === 'screen') sendScreen();
  if (act === 'lock') setLock(!locked);
}
floatZone.addEventListener('click', (e) => {
  const act = e.target?.closest?.('[data-act]')?.dataset?.act;
  if (act) floatAction(act);
});

async function togglePip() {
  if (pipWin) { pipWin.close(); return; }
  if (!('documentPictureInPicture' in window)) {
    return showMsg('Este navegador não tem a janela flutuante (precisa de Chrome, Edge ou Brave recente). Use a janela normal.');
  }
  try {
    pipWin = await documentPictureInPicture.requestWindow({ width: 720, height: 220 });
  } catch (e) {
    return showMsg('Não consegui abrir a janelinha: ' + (e?.message || e));
  }
  // Copia o CSS da página para a janelinha.
  const css = [...document.styleSheets].map((s) => { try { return [...s.cssRules].map((r) => r.cssText).join('\n'); } catch { return ''; } }).join('\n');
  const style = pipWin.document.createElement('style');
  style.textContent = css;
  pipWin.document.head.append(style);
  pipWin.document.body.className = 'pip';
  pipWin.document.documentElement.dataset.theme = document.documentElement.dataset.theme;
  pipWin.document.body.append(floatZone); // os mesmos elementos: tudo continua atualizando
  pipWin.document.addEventListener('keydown', hotkey);
  $('btnPip').textContent = 'Fechar janelinha';

  // O texto se ajusta sozinho: a maior fonte que cabe na janela, sem barra de rolagem.
  let queued = false;
  const obs = new MutationObserver(() => {
    if (queued || !pipWin) return;
    queued = true;
    pipWin.requestAnimationFrame(() => { queued = false; fitAnswer(); });
  });
  obs.observe(floatZone, { childList: true, subtree: true, characterData: true });
  pipWin.addEventListener('resize', fitAnswer);
  // Clicar na linha "anterior" troca a resposta atual pela anterior (e de volta).
  el.prevCard.onclick = () => { pipWin?.document.body.classList.toggle('showprev'); fitAnswer(); };
  fitAnswer();

  pipWin.addEventListener('pagehide', () => {
    obs.disconnect();
    el.prevCard.onclick = null;
    mainHome.insertBefore(floatZone, mainAnchor); // volta para a página principal
    pipWin = null;
    $('btnPip').textContent = 'Janelinha';
  });
}

function fitAnswer() {
  if (!pipWin) return;
  const body = pipWin.document.body;
  let fs = Math.min(40, fsBase + 5);
  const fits = () => floatZone.offsetHeight + 36 <= pipWin.innerHeight; // 10 px em cima, 26 px embaixo
  body.classList.remove('tight');
  body.style.setProperty('--fs', fs + 'px');
  while (fs > 12 && !fits()) {
    fs -= 1;
    body.style.setProperty('--fs', fs + 'px');
  }
  if (!fits()) {
    // Sem a linha "anterior" sobra espaço: tenta de novo com uma letra um pouco maior.
    body.classList.add('tight');
    fs = Math.min(18, fsBase + 5);
    body.style.setProperty('--fs', fs + 'px');
    while (fs > 12 && !fits()) { fs -= 1; body.style.setProperty('--fs', fs + 'px'); }
  }
}
window.__agent.fitAnswer = fitAnswer;
window.__agent.setPip = (w) => { pipWin = w; }; // gancho para testes
$('btnPip').onclick = togglePip;
addEventListener('cue-theme', (e) => { if (pipWin) pipWin.document.documentElement.dataset.theme = e.detail; });

/* ───────── perfil ───────── */
let profileId = store.get('agente.profile', null);
function renderAsks(list) {
  const ol = $('askList');
  ol.replaceChildren(...list.map((q) => { const li = document.createElement('li'); const b = document.createElement('b'); b.textContent = q; li.append(b); return li; }));
  $('asksCard').hidden = !list.length;
}
async function loadProfiles() {
  try {
    const r = await fetch('/api/profiles');
    const { profiles } = await r.json();
    const sel = $('profileSel');
    sel.replaceChildren(...profiles.map((x) => { const o = document.createElement('option'); o.value = x.id; o.textContent = x.name; return o; }));
    if (!profiles.some((x) => x.id === profileId)) profileId = profiles[0]?.id ?? null;
    if (profileId) sel.value = profileId;
    else { const o = document.createElement('option'); o.textContent = 'nenhum: clique em Preparar'; sel.replaceChildren(o); }
    if (profileId) store.set('agente.profile', profileId);
    send({ type: 'profile', id: profileId });
  } catch { /* servidor ainda subindo */ }
}
$('profileSel').onchange = (e) => { profileId = e.target.value; store.set('agente.profile', profileId); clearAll(); send({ type: 'profile', id: profileId }); };

applyFs();
connect();
loadProfiles();
