import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { cfg, ROOT, makeClient, liveVariants, streamAnswer, friendlyError } from './src/config.js';
import { listProfiles, readProfile, writeProfile, createProfile, deleteProfile, validId, normalize as normalizeProfile } from './src/perfil.js';
import { organizeMemory, generateAnswers, reviewProfile } from './src/prep.js';

const ai = makeClient();
// Reações soltas em inglês, português e espanhol: não são perguntas.
const BACKCHANNEL = /^(?:(?:yes|yeah|yep|okay|ok|right|sure|mhm|uh-?huh|hmm|i see|got it|great|good|nice|cool|exactly|correct|perfect|interesting|alright|all right|understood|thanks|thank you|sounds good|makes sense|absolutely|of course|no problem|sim|certo|claro|entendi|entendo|beleza|legal|ótimo|otimo|perfeito|obrigad[oa]|tá bom|ta bom|tudo bem|exato|aham|uhum|sí|si|vale|bueno|bien|muy bien|genial|perfecto|entiendo|entendido|gracias|muchas gracias|de acuerdo|exacto|ajá|aja|dale|listo)[\s.,!?¡¿]*)+$/i;

// Registro da sessão (só no seu computador): perguntas e respostas, para o debrief e o follow-up.
const SESSIONS = path.join(ROOT, 'sessoes');
const spokenText = (t) => t.replace(/(^|\s)\/\/?(?=\s|$)/g, ' ').replace(/\*([^*\n]+)\*/g, '$1').replace(/[ \t]{2,}/g, ' ').trim();
function openLog(profileName = '') {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const file = path.join(SESSIONS, `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.md`);
  return {
    file,
    write(block) {
      try {
        fs.mkdirSync(SESSIONS, { recursive: true });
        if (!fs.existsSync(file)) fs.writeFileSync(file, `# Sessão de ${d.toLocaleString('pt-BR')}${profileName ? ' · ' + profileName : ''}\n\nPerguntas detectadas e respostas mostradas. Use no debrief.\n`);
        fs.appendFileSync(file, block);
      } catch (e) { console.error('[registro]', e?.message || e); }
    },
  };
}
const PUBLIC = path.join(ROOT, 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json',
};

// Só esta própria página fala com o servidor: confere o Host (contra DNS rebinding) e a Origin (contra outros sites).
const hosts = new Set([`127.0.0.1:${cfg.port}`, `localhost:${cfg.port}`]);
const origins = new Set([...hosts].map((h) => `http://${h}`));

const json = (res, code, body) => {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
};
function readBody(req, max = 6_000_000) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > max) { reject(new Error('Pedido grande demais.')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { reject(new Error('JSON inválido.')); } });
    req.on('error', reject);
  });
}

// Trabalhos de preparação com IA: um por vez por perfil, cancelados se a pessoa fechar a página.
async function api(req, res, url) {
  if (!hosts.has(req.headers.host || '')) return json(res, 403, { error: 'Host não permitido.' });
  if (req.method !== 'GET' && !origins.has(req.headers.origin || '')) return json(res, 403, { error: 'Origem não permitida.' });
  if (req.method !== 'GET' && !String(req.headers['content-type'] || '').startsWith('application/json')) return json(res, 415, { error: 'Use application/json.' });
  const parts = url.pathname.split('/').filter(Boolean).slice(1); // depois de "api"
  try {
    if (parts[0] === 'config' && req.method === 'GET') {
      return json(res, 200, { hasKey: !!cfg.apiKey, prepModel: cfg.prepModel, answerModel: cfg.answerModel });
    }
    if (parts[0] === 'profiles' && !parts[1]) {
      if (req.method === 'GET') return json(res, 200, { profiles: listProfiles() });
      if (req.method === 'POST') {
        const b = await readBody(req);
        const extra = b.example ? readExample() : {};
        return json(res, 200, { profile: createProfile(String(b.name || extra.name || '').trim() || 'Meu perfil', extra) });
      }
    }
    if (parts[0] === 'profiles' && parts[1]) {
      const id = parts[1];
      if (!validId(id)) return json(res, 400, { error: 'Identificador inválido.' });
      if (!parts[2]) {
        if (req.method === 'GET') { const p = readProfile(id); return p ? json(res, 200, { profile: p }) : json(res, 404, { error: 'Perfil não encontrado.' }); }
        if (req.method === 'PUT') {
          if (!readProfile(id)) return json(res, 404, { error: 'Perfil não encontrado.' });
          const b = await readBody(req);
          return json(res, 200, { profile: writeProfile(id, b.profile) });
        }
        if (req.method === 'DELETE') return json(res, deleteProfile(id) ? 200 : 404, { ok: true });
      }
      // IA de preparação: usa o que está NA TELA (o corpo traz o perfil atual), sem exigir salvar antes.
      if (parts[2] === 'prep' && req.method === 'POST' && ['memory', 'answers', 'review'].includes(parts[3])) {
        if (!ai) return json(res, 400, { error: 'Falta GEMINI_API_KEY no arquivo .env.' });
        const b = await readBody(req);
        const base = readProfile(id);
        if (!base) return json(res, 404, { error: 'Perfil não encontrado.' });
        const profile = b.profile ? normalizeProfile(b.profile, id) : base;
        if (!(profile.about || profile.memory).trim() && parts[3] !== 'review') return json(res, 400, { error: 'Escreva primeiro as suas informações (currículo, histórias, fatos).' });
        const ctl = new AbortController();
        res.on('close', () => { if (!res.writableEnded) ctl.abort(); });
        const fn = { memory: organizeMemory, answers: generateAnswers, review: reviewProfile }[parts[3]];
        return json(res, 200, await fn({ ai, profile, signal: ctl.signal }));
      }
    }
    return json(res, 404, { error: 'Rota não encontrada.' });
  } catch (e) {
    console.error('[api]', String(e?.message || e).slice(0, 300));
    return json(res, 500, { error: friendlyError(e) });
  }
}
function readExample() {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'exemplo', 'perfil.json'), 'utf8')); } catch { return {}; }
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname.startsWith('/api/')) return void api(req, res, url);
  if (url.pathname === '/health') {
    return json(res, 200, { hasKey: !!cfg.apiKey, answerModel: cfg.answerModel, fallbackModel: cfg.fallbackModel, liveModel: cfg.liveModel, silenceMs: cfg.silenceMs });
  }
  const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  const file = path.resolve(PUBLIC, rel);
  if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404); return res.end('not found');
  }
  // Marca e fontes quase não mudam: ficam em cache. O resto vale ao recarregar (F5).
  const stable = /^\/(brand|fonts)\//.test(url.pathname);
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': stable ? 'public, max-age=86400' : 'no-store' });
  fs.createReadStream(file).pipe(res);
});

// Só aceita conexões vindas desta própria página (evita que outro site use o servidor local).
const allowed = new Set([`http://127.0.0.1:${cfg.port}`, `http://localhost:${cfg.port}`]);
const wss = new WebSocketServer({ server, path: '/ws', verifyClient: ({ origin }) => allowed.has(origin) });

wss.on('connection', (ws) => {
  const st = {
    live: null, liveGen: 0, wantLive: false, variant: 0, reconnects: [],
    profileId: null, auto: true, buffer: '', lastHeard: '', timer: null, abort: null, answerId: 0, lastQuestion: '', history: [],
    log: null,
  };
  const send = (o) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); };

  async function answer(question, image = null) {
    st.abort?.abort();
    const ctl = new AbortController();
    st.abort = ctl;
    const id = ++st.answerId;
    if (!image) st.lastQuestion = question; // "Responder agora" não deve repetir o rótulo da tela
    const profile = st.profileId ? readProfile(st.profileId) : null;
    if (!profile) {
      send({ type: 'error', where: 'config', message: 'Escolha ou crie um perfil (botão "Preparar") antes de pedir uma resposta.' });
      return;
    }
    send({ type: 'answer_start', id, question, screen: !!image });
    if (!ai) { send({ type: 'error', where: 'config', message: 'Falta GEMINI_API_KEY no arquivo .env' }); return send({ type: 'answer_end', id }); }
    let text = '';
    try {
      const r = await streamAnswer({
        ai, profile, question, history: st.history, signal: ctl.signal,
        image, heard: image ? (st.buffer.trim() || st.lastHeard).slice(-600) : '',
        onDelta: (d) => { text += d; send({ type: 'answer_delta', id, text: d }); },
      });
      if (ctl.signal.aborted) return;
      if (r?.replace) text = r.replace;
      if (!/^\(listening\)/i.test(text.trim())) {
        st.history.push({ q: question, a: text });
        if (st.history.length > 6) st.history.shift();
        st.log ??= openLog(profile.name);
        const t = new Date().toLocaleTimeString('pt-BR');
        st.log.write(`\n## ${t} · ${question}\n\n${spokenText(text)}\n\n_${r?.firstTokenMs ?? '?'} ms${r?.usedFallback ? ' · modelo reserva: ' + r.model : ''}_\n`);
      }
      send({ type: 'answer_end', id, text: r?.replace, firstTokenMs: r?.firstTokenMs ?? null, totalMs: r?.totalMs ?? null, model: r?.model ?? null, fallback: !!r?.usedFallback });
    } catch (e) {
      if (ctl.signal.aborted) return;
      console.error('[resposta]', String(e?.message || e).slice(0, 300));
      send({ type: 'error', where: 'answer', message: friendlyError(e) });
      send({ type: 'answer_end', id });
    }
  }

  function touchTimer() {
    clearTimeout(st.timer);
    st.timer = setTimeout(() => {
      if (!st.auto) return; // modo manual: a pergunta fica acumulada até "Responder agora"
      const q = st.buffer.trim();
      st.buffer = '';
      if (q) st.lastHeard = q;
      if (q.length < 6) return;
      // Reações soltas ("okay", "right", "thank you") não são perguntas: nem chamam o modelo.
      if (q.split(/\s+/).length <= 5 && BACKCHANNEL.test(q)) {
        return send({ type: 'ignored', text: q });
      }
      answer(q);
    }, cfg.silenceMs);
  }

  function handleLive(m) {
    const sc = m.serverContent;
    if (!sc) return;
    const done = sc.inputTranscription?.text;
    const interim = sc.interimInputTranscription?.text;
    if (done) {
      // Duas falas seguidas podem chegar coladas ("walk meQuestion two"): separa antes de uma maiúscula.
      if (/[\p{Ll}.,!?"']$/u.test(st.buffer) && /^\p{Lu}\p{Ll}/u.test(done)) st.buffer += ' ';
      st.buffer += done;
      send({ type: 'transcript', text: st.buffer });
      touchTimer();
    } else if (interim) {
      send({ type: 'transcript', text: st.buffer + interim, partial: true });
      touchTimer();
    }
  }

  async function openLive() {
    if (!ai) return send({ type: 'error', where: 'config', message: 'Falta GEMINI_API_KEY no arquivo .env' });
    const variants = liveVariants(readProfile(st.profileId)?.vocabulary || []);
    const v = variants[Math.min(st.variant, variants.length - 1)];
    const gen = ++st.liveGen;
    let openedAt = 0;
    let gotText = false;
    send({ type: 'status', live: 'connecting' });
    try {
      const session = await ai.live.connect({
        model: cfg.liveModel,
        config: v.config,
        callbacks: {
          onopen: () => { openedAt = Date.now(); },
          onmessage: (m) => {
            if (gen !== st.liveGen) return;
            const sc = m.serverContent;
            if (sc?.inputTranscription?.text || sc?.interimInputTranscription?.text) gotText = true;
            handleLive(m);
          },
          onerror: (e) => {
            if (gen !== st.liveGen) return;
            send({ type: 'error', where: 'live', message: String(e?.message || e) });
          },
          onclose: (e) => {
            if (gen !== st.liveGen) return;
            st.live = null;
            if (!st.wantLive) return;
            const reason = `${e?.code ?? ''} ${e?.reason ?? ''}`.trim();
            // Fechou logo após abrir, sem nada transcrito: provável configuração recusada. Tenta a variante mais simples.
            if (!gotText && openedAt && Date.now() - openedAt < 4000 && st.variant < variants.length - 1) {
              st.variant++;
              send({ type: 'status', live: 'connecting', note: `Configuração recusada (${reason || 'sem motivo'}). Tentando modo simples.` });
              return void openLive();
            }
            // Sessões ao vivo têm limite de tempo: reconecta sozinho, com teto de tentativas.
            const now = Date.now();
            st.reconnects = st.reconnects.filter((t) => now - t < 30000);
            if (st.reconnects.length >= 5) {
              st.wantLive = false;
              send({ type: 'status', live: 'off' });
              return send({ type: 'error', where: 'live', message: `Conexão ao vivo caiu várias vezes seguidas (${reason || 'sem motivo'}). Rode "npm run check" para diagnosticar.` });
            }
            st.reconnects.push(now);
            send({ type: 'status', live: 'connecting', note: 'Reconectando…' });
            setTimeout(() => { if (st.wantLive && !st.live) openLive(); }, 400);
          },
        },
      });
      if (gen !== st.liveGen || !st.wantLive) { session.close(); return; }
      st.live = session;
      send({ type: 'status', live: 'listening', variant: v.name });
    } catch (e) {
      send({ type: 'status', live: 'off' });
      send({ type: 'error', where: 'live', message: String(e?.message || e) });
      st.wantLive = false;
    }
  }

  function stopLive() {
    st.wantLive = false;
    st.liveGen++;
    try { st.live?.close(); } catch { /* já fechada */ }
    st.live = null;
    clearTimeout(st.timer);
    send({ type: 'status', live: 'off' });
  }

  ws.on('message', (data, isBinary) => {
    if (isBinary) {
      if (!st.live) return;
      try {
        st.live.sendRealtimeInput({ audio: { data: Buffer.from(data).toString('base64'), mimeType: 'audio/pcm;rate=16000' } });
      } catch { /* sessão fechando */ }
      return;
    }
    let msg;
    try { msg = JSON.parse(data.toString()); } catch { return; }
    if (msg.type === 'profile') {
      const p = validId(msg.id) ? readProfile(msg.id) : null;
      st.profileId = p ? p.id : null; st.history = []; st.lastQuestion = ''; st.log = null;
      send({ type: 'profile', id: st.profileId, name: p?.name ?? '', askThem: p?.askThem ?? [], answers: p?.answers?.length ?? 0 });
    }
    else if (msg.type === 'start') { st.wantLive = true; st.reconnects = []; if (!st.live) openLive(); }
    else if (msg.type === 'stop') stopLive();
    else if (msg.type === 'auto') st.auto = !!msg.value;
    else if (msg.type === 'screen') {
      // Quadro da tela compartilhada (JPEG em base64). Só vale com chave e com tamanho razoável.
      const data = typeof msg.image === 'string' ? msg.image.replace(/^data:image\/jpeg;base64,/, '') : '';
      if (!data || data.length > 6_000_000 || !/^[A-Za-z0-9+/=]+$/.test(data)) return send({ type: 'error', where: 'screen', message: 'Imagem da tela inválida ou grande demais.' });
      if (st.buffer.trim()) st.lastHeard = st.buffer.trim();
      st.buffer = ''; clearTimeout(st.timer); // a fala acumulada vira contexto da imagem, não uma pergunta separada
      answer(`📷 Tela compartilhada (${new Date().toLocaleTimeString('pt-BR')})`, { mimeType: 'image/jpeg', data });
    }
    else if (msg.type === 'ask' && typeof msg.text === 'string' && msg.text.trim()) answer(msg.text.trim().slice(0, 2000));
    else if (msg.type === 'answer_now') {
      const q = st.buffer.trim() || st.lastQuestion;
      st.buffer = '';
      clearTimeout(st.timer);
      if (q) answer(q);
    } else if (msg.type === 'clear') {
      st.buffer = ''; st.history = []; st.lastQuestion = '';
      clearTimeout(st.timer);
      st.abort?.abort();
    }
  });

  ws.on('close', () => { stopLive(); st.abort?.abort(); });
  send({ type: 'hello', hasKey: !!cfg.apiKey, answerModel: cfg.answerModel, liveModel: cfg.liveModel, silenceMs: cfg.silenceMs });
});

server.listen(cfg.port, '127.0.0.1', () => {
  console.log(`Cue rodando em http://127.0.0.1:${cfg.port}`);
  console.log(cfg.apiKey ? `Modelo de resposta: ${cfg.answerModel} | transcrição: ${cfg.liveModel}` : 'ATENÇÃO: falta GEMINI_API_KEY no arquivo .env');
});
