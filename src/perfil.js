// Perfis: tudo o que o agente sabe sobre UMA pessoa. Fica em perfis/<id>/perfil.json, só no seu computador.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './paths.js';

export const PERFIS = path.join(ROOT, 'perfis');
const LIXEIRA = path.join(PERFIS, '_lixeira');
export const MODES = ['base', 'instant', 'fixed'];

const LIMITS = { about: 80000, job: 30000, rules: 12000, memory: 60000, answerText: 4000, answers: 150, triggers: 20, vocab: 120, askThem: 20 };

export const validId = (id) => typeof id === 'string' && /^[a-z0-9][a-z0-9-]{0,39}$/.test(id) && id !== '_lixeira';

export function slugify(text, fallback = 'perfil') {
  const s = String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 36);
  return s || fallback;
}

const str = (v, max) => (typeof v === 'string' ? v.replace(/\r\n/g, '\n').slice(0, max) : '');
const strList = (v, max, item = 200) => (Array.isArray(v) ? v : []).map((x) => str(x, item).trim()).filter(Boolean).slice(0, max);

/** Uma regex de gatilho vale se compila e não é gigante. */
export function validTrigger(t) {
  if (typeof t !== 'string' || !t.trim() || t.length > 300) return false;
  try { new RegExp(t, 'i'); return true; } catch { return false; }
}

/** Garante a forma do perfil, não importa de onde veio (arquivo editado à mão, resposta de IA, formulário). */
export function normalize(input, id) {
  const p = input && typeof input === 'object' ? input : {};
  const used = new Set();
  const answers = (Array.isArray(p.answers) ? p.answers : []).slice(0, LIMITS.answers).map((a, i) => {
    let aid = slugify(a?.id || a?.title || `r${i + 1}`, `r${i + 1}`);
    while (used.has(aid)) aid += '-2';
    used.add(aid);
    return {
      id: aid,
      title: str(a?.title, 200).trim() || `Resposta ${i + 1}`,
      triggers: strList(a?.triggers, LIMITS.triggers, 300).filter(validTrigger),
      text: str(a?.text, LIMITS.answerText).trim(),
      mode: MODES.includes(a?.mode) ? a.mode : 'base',
      topic: !!a?.topic,
    };
  });
  return {
    id,
    name: str(p.name, 80).trim() || 'Sem nome',
    language: str(p.language, 40).trim() || 'English',
    level: str(p.level, 40).trim() || 'C1',
    role: str(p.role, 200).trim(),
    about: str(p.about, LIMITS.about),
    job: str(p.job, LIMITS.job),
    rules: str(p.rules, LIMITS.rules),
    memory: str(p.memory, LIMITS.memory),
    vocabulary: strList(p.vocabulary, LIMITS.vocab, 60),
    askThem: strList(p.askThem, LIMITS.askThem, 300),
    answers,
    updatedAt: new Date().toISOString(),
  };
}

const fileOf = (id) => path.join(PERFIS, id, 'perfil.json');

export function listProfiles() {
  try { fs.mkdirSync(PERFIS, { recursive: true }); } catch { /* sem permissão */ }
  const out = [];
  for (const d of fs.readdirSync(PERFIS, { withFileTypes: true })) {
    if (!d.isDirectory() || !validId(d.name)) continue;
    try {
      const p = JSON.parse(fs.readFileSync(fileOf(d.name), 'utf8'));
      out.push({
        id: d.name, name: p.name || d.name, role: p.role || '', updatedAt: p.updatedAt || '',
        hasMemory: !!(p.memory || '').trim(), answers: (p.answers || []).length,
      });
    } catch { /* pasta sem perfil.json */ }
  }
  return out.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

export function readProfile(id) {
  if (!validId(id)) return null;
  try { return normalize({ ...JSON.parse(fs.readFileSync(fileOf(id), 'utf8')) }, id); } catch { return null; }
}

export function writeProfile(id, data) {
  if (!validId(id)) throw new Error('Identificador de perfil inválido.');
  const p = normalize(data, id);
  fs.mkdirSync(path.join(PERFIS, id), { recursive: true });
  const tmp = fileOf(id) + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(p, null, 2));
  fs.renameSync(tmp, fileOf(id)); // troca inteira: um erro no meio não deixa o perfil pela metade
  return p;
}

export function createProfile(name, extra = {}) {
  const base = slugify(name);
  let id = base; let n = 2;
  while (fs.existsSync(path.join(PERFIS, id))) id = `${base.slice(0, 34)}-${n++}`;
  return writeProfile(id, { ...extra, name: name || 'Sem nome' });
}

/** Não apaga de verdade: move para perfis/_lixeira, de onde dá para recuperar. */
export function deleteProfile(id) {
  if (!validId(id) || !fs.existsSync(path.join(PERFIS, id))) return false;
  fs.mkdirSync(LIXEIRA, { recursive: true });
  fs.renameSync(path.join(PERFIS, id), path.join(LIXEIRA, `${id}-${Date.now()}`));
  return true;
}

/* ───────── o que o modelo recebe ───────── */

const read = (f) => fs.readFileSync(path.join(ROOT, 'contexto', f), 'utf8');

/** Relê instrucoes.md e o perfil a cada pergunta: editar vale sem reiniciar. */
export function loadContext(profile) {
  const who = profile?.name && profile.name !== 'Sem nome' ? profile.name : 'the candidate';
  const head = read('instrucoes.md')
    .replaceAll('{{NAME}}', who)
    .replaceAll('{{LANGUAGE}}', profile?.language || 'English')
    .replaceAll('{{LEVEL}}', profile?.level || 'C1');
  const parts = [head];
  const knowledge = (profile?.memory || '').trim() || (profile?.about || '').trim();
  parts.push(`# KNOWLEDGE ABOUT ${who.toUpperCase()}\n\n${knowledge || '(nothing was provided: say honestly that you have no facts, start with the ⚠ symbol)'}`);
  if (profile?.job?.trim()) parts.push(`# THIS INTERVIEW (role, company, job posting)\n\n${profile.job.trim()}`);
  if (profile?.rules?.trim()) parts.push(`# PERSONAL RULES (set by ${who}; they override everything above except the FORMAT)\n\n${profile.rules.trim()}`);
  const withText = (profile?.answers || []).filter((a) => a.text);
  if (withText.length) {
    parts.push('# PREPARED ANSWERS\n\n' + withText.map((a) => `[${a.id}] ${a.title}${a.mode === 'fixed' ? ` (FIXED: reply only with the token [[FIXED:${a.id}]])` : ''}\n${a.text}`).join('\n\n'));
  }
  const undefinedFixed = (profile?.answers || []).filter((a) => a.mode === 'fixed' && !a.text);
  if (undefinedFixed.length) {
    parts.push(`# SENSITIVE TOPICS WITHOUT A PREPARED ANSWER (reply EXACTLY "⚠ Use your own prepared answer.")\n\n${undefinedFixed.map((a) => `- ${a.title}`).join('\n')}`);
  }
  return parts.join('\n\n');
}

/** Respostas fixas: o modelo só devolve o token; o texto exato vem daqui. */
export function fixedAnswers(profile) {
  const out = {};
  for (const a of profile?.answers || []) if (a.mode === 'fixed' && a.text) out[a.id] = a.text;
  return out;
}

/* ───────── respostas instantâneas (sem chamar o modelo) ───────── */

const matches = (a, q) => a.triggers.some((t) => { try { return new RegExp(t, 'i').test(q); } catch { return false; } });

/** Português ou espanhol? Heurística simples por palavras comuns; inglês (ou dúvida) devolve ''. */
export function detectLanguage(text) {
  const t = ` ${String(text).toLowerCase().replace(/[.,;:!?¿¡"()]/g, ' ')} `;
  const count = (words) => words.reduce((n, w) => n + (t.includes(` ${w} `) ? 1 : 0), 0);
  const en = count(['the', 'you', 'your', 'what', 'how', 'why', 'do', 'did', 'are', 'is', 'and', 'to', 'of', 'in', 'about', 'can', 'tell', 'me', 'with', 'have']);
  const pt = count(['você', 'voce', 'vocês', 'não', 'nao', 'como', 'qual', 'quais', 'que', 'uma', 'um', 'para', 'com', 'sobre', 'fale', 'me', 'sua', 'seu', 'está', 'mantém', 'experiência', 'por', 'mais', 'muito', 'trabalho', 'isso', 'faz', 'fez', 'é', 'em', 'de']) + (/[ãõç]/.test(t) ? 2 : 0);
  const es = count(['usted', 'tú', 'tu', 'cuál', 'cuáles', 'qué', 'cómo', 'por', 'para', 'con', 'sobre', 'una', 'un', 'el', 'los', 'las', 'puedes', 'cuéntame', 'háblame', 'trabajo', 'experiencia', 'eres', 'estás', 'tienes', 'te', 'mi', 'es', 'en', 'de', 'y']) + (/[ñ¿¡]/.test(String(text)) ? 2 : 0) + (/[áéíóú]/.test(t) && !/[ãõç]/.test(t) ? 1 : 0);
  if (pt >= 3 && pt > en && pt >= es) return 'Brazilian Portuguese';
  if (es >= 3 && es > en && es > pt) return 'Spanish';
  return '';
}

/** Idioma da pergunta SE for diferente do idioma da entrevista do perfil; senão ''. */
export function languageNote(question, profile) {
  const d = detectLanguage(question);
  if (!d) return '';
  const main = String(profile?.language || 'English').toLowerCase();
  if (d === 'Brazilian Portuguese' && /portugu/.test(main)) return '';
  if (d === 'Spanish' && /spanish|espa/.test(main)) return '';
  return d;
}

/**
 * Pergunta que casa com UMA resposta marcada "instantânea" ou "fixa": devolve o texto exato, sem chamar o modelo.
 * Assuntos soltos ("tell me about your Kubernetes experience") só valem se nenhuma pergunta direta casar.
 */
export function quickAnswer(question, profile) {
  const q = String(question).replace(/^[\s\S]*\bquestion \w+\.\s*/i, '');
  if (q.split(/\s+/).length > 30 || languageNote(q, profile)) return '';
  // Histórico de salário e mais de um assunto na mesma pergunta ficam com o modelo.
  if (/\b(current|previous|last) (salary|compensation)\b|salary history|currently (make|earn)/i.test(q)) return '';
  const pool = (profile?.answers || []).filter((a) => a.mode !== 'base' && a.text && a.triggers.length);
  let hits = pool.filter((a) => !a.topic && matches(a, q));
  if (!hits.length && /experience|have you|how (do|did) you|familiar|do you (know|use)|comfortable|tell me about|what about|work(ed)? with/i.test(q)
    && !/time (when )?you|\bwhy\b|how would|design|difference|explain|how many years/i.test(q)) {
    hits = pool.filter((a) => a.topic && matches(a, q));
  }
  return hits.length === 1 ? hits[0].text : '';
}

/** Pergunta sobre usar IA/assistente na própria entrevista, ou se está lendo: quem responde é a pessoa, nunca o modelo. */
export function asksAboutAiInInterview(text) {
  const t = String(text);
  if (/\bare you (reading|reading from)\b|\bvocê está lendo\b|\bestás leyendo\b/i.test(t)) return true;
  const ai = /\b(AI|A\.I\.|IA|ChatGPT|Claude|Gemini|copilot|assistant|assistente|artificial intelligence|inteligência artificial)\b/i;
  const live = /\b(during|in|for) (an? |this |these |your |our |the )?(live )?(job )?interviews?\b|\banswer(ing)? (the |these |this |our |my |interview )?questions?\b|\busing (an? )?(AI|assistant|tool)[^.?]{0,30}\b(right now|at the moment|currently|for this (call|conversation))\b|\b(na|nesta|durante a|em) entrevistas?\b|\bresponder (às |as )?perguntas\b|\ben (la |esta )?entrevista\b/i;
  return ai.test(t) && live.test(t);
}
