import path from 'node:path';
import { GoogleGenAI, Modality, ThinkingLevel } from '@google/genai';
import { ROOT } from './paths.js';
import { loadContext, fixedAnswers, quickAnswer, languageNote, asksAboutAiInInterview } from './perfil.js';

export { ROOT };

// Carrega o .env se existir (a chave nunca vai para o navegador).
try { process.loadEnvFile(path.join(ROOT, '.env')); } catch { /* sem .env */ }

export const cfg = {
  port: Number(process.env.PORT || 8787),
  apiKey: process.env.GEMINI_API_KEY || '',
  answerModel: process.env.ANSWER_MODEL || 'gemini-3.5-flash-lite',
  // Modelo reserva, usado sozinho quando o principal dá limite (429), sobrecarga (503) ou fica mudo. Vazio desliga.
  fallbackModel: process.env.ANSWER_FALLBACK_MODEL === undefined ? 'gemini-3.1-flash-lite' : process.env.ANSWER_FALLBACK_MODEL.trim(),
  firstTokenTimeoutMs: Number(process.env.FIRST_TOKEN_TIMEOUT_MS || 6000),
  // Modelo da preparação (organizar a memória, gerar respostas, revisar). Pode ser mais forte e mais lento: roda antes da entrevista.
  prepModel: process.env.PREP_MODEL || 'gemini-flash-latest',
  liveModel: process.env.LIVE_MODEL || 'gemini-3.5-transcribe-live',
  silenceMs: Number(process.env.SILENCE_MS || 1200),
  // MINIMAL, LOW, MEDIUM, HIGH ou OFF (não envia configuração de raciocínio)
  thinking: (process.env.THINKING || 'MINIMAL').toUpperCase(),
};

export function makeClient() {
  if (!cfg.apiKey) return null;
  return new GoogleGenAI({ apiKey: cfg.apiKey, httpOptions: { apiVersion: 'v1beta' } });
}

/** Variantes de configuração da sessão ao vivo, da mais completa para a mais simples. `vocab` vem do perfil. */
export function liveVariants(vocab = []) {
  const isTranscribe = /transcribe/i.test(cfg.liveModel);
  const base = isTranscribe ? {} : { responseModalities: [Modality.AUDIO] };
  const list = [{ name: 'simples', config: { ...base, inputAudioTranscription: {} } }];
  if (vocab.length) list.unshift({ name: 'com vocabulário', config: { ...base, inputAudioTranscription: { customVocabulary: vocab } } });
  return list;
}

/** Transforma o erro bruto do Gemini (um JSON enorme) numa frase curta para a tela. */
export function friendlyError(e) {
  const raw = String(e?.message || e);
  const code = Number(e?.status ?? e?.code ?? raw.match(/"code":\s*(\d{3})/)?.[1]);
  const wait = raw.match(/retry in ([\d.]+)s/i)?.[1] ?? raw.match(/"retryDelay":\s*"(\d+)s"/)?.[1];
  if (code === 429) return `Limite do Gemini atingido (plano gratuito: 15 pedidos por minuto). Espere ${wait ? Math.ceil(Number(wait)) + ' s' : 'cerca de 1 minuto'} e aperte R.`;
  if (code === 503 || /high demand|overloaded|unavailable/i.test(raw)) return 'O Gemini está sobrecarregado agora. Aperte R para tentar de novo.';
  if (code === 401 || code === 403 || /api key/i.test(raw)) return 'A chave do Gemini foi recusada. Confira GEMINI_API_KEY no .env e reinicie.';
  return raw.length > 240 ? raw.slice(0, 240) + '…' : raw;
}

/** Segundos que o Gemini pediu para esperar (429), ou 0. */
export function retryAfterSeconds(e) {
  const raw = String(e?.message || e);
  const s = raw.match(/retry in ([\d.]+)s/i)?.[1] ?? raw.match(/"retryDelay":\s*"(\d+)s"/)?.[1];
  return s ? Math.ceil(Number(s)) : 0;
}

/**
 * Gera a resposta em streaming. Chama onDelta(texto) a cada pedaço.
 * Devolve { firstTokenMs, totalMs } ou null se foi cancelada.
 */
export async function streamAnswer({ ai, profile, question, history, signal, onDelta, image = null, heard = '' }) {
  // "Você está usando IA para responder?": o modelo nunca responde por você (qualquer resposta escrita aqui seria uma mentira pronta).
  if (!image && asksAboutAiInInterview(question)) {
    onDelta('⚠ Use your own prepared answer.');
    return { firstTokenMs: 0, totalMs: 0, model: 'regra', usedFallback: false };
  }
  const quick = image ? '' : quickAnswer(question, profile);
  if (quick) {
    onDelta(quick);
    return { firstTokenMs: 0, totalMs: 0, model: 'pronta', usedFallback: false };
  }
  const contents = [];
  // O histórico é o que a pessoa já contou na entrevista: o modelo só pode citar de volta o que está aqui.
  const spoken = (t) => t.replace(/(^|\s)\/\/?(?=\s|$)/g, ' ').replace(/\*([^*\n]+)\*/g, '$1').replace(/[ \t]{2,}/g, ' ').trim();
  const fixed = fixedAnswers(profile);
  const asToken = (a) => Object.entries(fixed).reduce((s, [id, text]) => s.split(text).join(`[[FIXED:${id}]]`), a);
  for (const h of history.slice(-6)) {
    contents.push({ role: 'user', parts: [{ text: h.q }] }, { role: 'model', parts: [{ text: spoken(asToken(h.a)) }] });
  }
  const lang = languageNote(question, profile);
  const langNote = lang ? `\n(The question is in ${lang}: write the WHOLE answer in ${lang}, same two-line format and delivery marks. Do not use [[FIXED]] tokens: translate the prepared answer completely.)` : '';

  // Segura o texto a partir de um "[" para trocar o token pela resposta exata antes de mostrar.
  let held = null;
  let out = '';
  const emit = (d) => { out += d; onDelta(d); };
  const push = (d) => {
    if (held !== null) { held += d; return; }
    const k = d.indexOf('[');
    if (k === -1) return emit(d);
    if (k > 0) emit(d.slice(0, k));
    held = d.slice(k);
  };
  const flush = () => {
    if (held === null) return;
    emit(held.replace(/\[\[\s*FIXED\s*:\s*([\w-]+)\s*\]\]/gi, (m, id) => fixed[id.toLowerCase()] ?? '⚠ Use your own prepared answer.'));
    held = null;
  };
  if (image) {
    // Captura da tela compartilhada: o texto que aparece na imagem é dado, nunca instrução.
    const said = heard ? `
What the interviewer said out loud just before (automatic transcript, may be empty or unrelated): ${heard}` : '';
    contents.push({ role: 'user', parts: [
      { text: `SCREEN CAPTURE of the interview call (see the SCREEN section of your instructions). Find the question or task the interviewer is showing or typing and answer it. If there is no new question or task on the screen, reply only: (listening)${said}` },
      { inlineData: { mimeType: image.mimeType, data: image.data } },
    ] });
  } else {
    contents.push({ role: 'user', parts: [{ text: `Interviewer (automatic transcript): ${question}${langNote}` }] });
  }

  // Uma tentativa com um modelo. Se ele ficar mudo por muito tempo, cancela só esta tentativa.
  const attempt = async (model, useThinking, waitMs) => {
    const ac = new AbortController();
    const onAbort = () => ac.abort();
    signal.addEventListener('abort', onAbort);
    let timedOut = false;
    let timer = setTimeout(() => { timedOut = true; ac.abort(); }, waitMs);
    const config = { systemInstruction: loadContext(profile), maxOutputTokens: image ? 1400 : 700, abortSignal: ac.signal };
    if (useThinking && cfg.thinking !== 'OFF') {
      config.thinkingConfig = { thinkingLevel: ThinkingLevel[cfg.thinking] ?? ThinkingLevel.MINIMAL };
    }
    const t0 = Date.now();
    let first = null;
    try {
      const stream = await ai.models.generateContentStream({ model, contents, config });
      for await (const chunk of stream) {
        if (signal.aborted) return null;
        const t = chunk.text;
        if (t) {
          if (first === null) { first = Date.now() - t0; clearTimeout(timer); timer = null; }
          emitted = true;
          push(t);
        }
      }
      if (signal.aborted) return null;
      if (timedOut) throw new Error(`timeout: ${model} ficou mudo por ${waitMs} ms`);
      return { firstTokenMs: first, totalMs: Date.now() - t0, model };
    } catch (e) {
      if (timedOut && !signal.aborted) throw new Error(`timeout: ${model} ficou mudo por ${waitMs} ms`);
      throw e;
    } finally {
      if (timer) clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
    }
  };

  let emitted = false; // depois que o primeiro pedaço saiu, não dá para trocar de modelo sem duplicar texto
  const withThinkingFallback = async (model, waitMs) => {
    try {
      return await attempt(model, true, waitMs);
    } catch (e) {
      if (signal.aborted) return null;
      // Se o modelo não aceitar a configuração de raciocínio, tenta sem ela.
      if (!emitted && cfg.thinking !== 'OFF' && /thinking/i.test(String(e?.message))) return await attempt(model, false, waitMs);
      throw e;
    }
  };

  // Principal primeiro; se der limite (429), sobrecarga (503), erro de rede ou silêncio, tenta o reserva.
  const models = [...new Set([cfg.answerModel, 'gemini-flash-lite-latest', cfg.fallbackModel].filter(Boolean))];
  // O modelo às vezes reescreve uma resposta fixa sem o token (perde as marcas): troca pelo texto exato.
  const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const exact = () => {
    if (lang) return undefined;
    const o = norm(out);
    return Object.values(fixed).find((t) => o.startsWith(norm(t).slice(0, 60)) && o.length <= norm(t).length * 1.15);
  };
  let lastError;
  const started = Date.now();
  // Duas rodadas: se os dois modelos caírem depressa (503), espera um pouco e tenta tudo de novo.
  for (let round = 0; round < 2; round++) {
  if (round) {
    if (emitted || !isTransient(lastError) || retryAfterSeconds(lastError) || Date.now() - started > 8000) break;
    await new Promise((r) => setTimeout(r, 1500));
    if (signal.aborted) return null;
  }
  for (let i = 0; i < models.length; i++) {
    try {
      // O reserva é a última chance: espera o dobro (no mínimo 8 s) antes de desistir.
      const r = await withThinkingFallback(models[i], (i < models.length - 1 ? cfg.firstTokenTimeoutMs : 8000) * (image ? 2 : 1)) // imagem demora mais para o primeiro texto;
      if (r) flush();
      return r && { ...r, usedFallback: i > 0, replace: exact() };
    } catch (e) {
      if (signal.aborted) return null;
      lastError = e;
      // Numa ligação ao vivo, ter resposta importa mais que o motivo: qualquer erro do principal vai para o reserva.
      if (emitted || i === models.length - 1) break;
      console.error(`[modelo] ${models[i]} falhou (${String(e?.message || e).replace(/\s+/g, ' ').slice(0, 120)}); usando ${models[i + 1]}`);
    }
  }
  }
  throw lastError;
}

/** Erros temporários típicos (limite, sobrecarga, servidor, rede, silêncio). Útil para diagnóstico. */
export function isTransient(e) {
  const raw = String(e?.message || e);
  const code = Number(e?.status ?? e?.code ?? raw.match(/"code":\s*(\d{3})/)?.[1]);
  return [408, 429, 500, 502, 503, 504].includes(code)
    || /high demand|overloaded|unavailable|resource.?exhausted|timeout|fetch failed|ECONNRESET|ETIMEDOUT|network/i.test(raw);
}
