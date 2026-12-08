// Diagnóstico rápido: testa a chave, o modelo de resposta (com tempo) e a sessão de transcrição.
import { cfg, makeClient, liveVariants, streamAnswer } from '../src/config.js';
import { listProfiles, readProfile } from '../src/perfil.js';

const ai = makeClient();
if (!ai) {
  console.log('✗ Falta GEMINI_API_KEY. Copie .env.example para .env e preencha a chave.');
  process.exit(1);
}
// Perfil: --perfil=id ou o primeiro da lista.
const wanted = process.argv.find((a) => a.startsWith('--perfil='))?.slice(9);
const profile = readProfile(wanted || listProfiles()[0]?.id);
if (!profile) {
  console.log('✗ Nenhum perfil. Rode "npm start", abra http://127.0.0.1:8787/preparar.html e crie o seu.');
  process.exit(1);
}
console.log(['Perfil: ' + profile.name, 'Modelo de resposta: ' + cfg.answerModel, 'Modelo de preparação: ' + cfg.prepModel, 'Modelo de transcrição: ' + cfg.liveModel, ''].join(String.fromCharCode(10)));

// 1) Resposta em streaming
try {
  let text = '';
  const r = await streamAnswer({
    ai,
    profile,
    question: 'Can you describe a project you are proud of?',
    history: [],
    signal: new AbortController().signal,
    onDelta: (d) => { text += d; },
  });
  console.log(`✓ Resposta OK. Primeiro texto em ${r.firstTokenMs} ms, total ${r.totalMs} ms (${text.split(/\s+/).length} palavras).`);
  console.log(text.split('\n').slice(0, 3).join('\n') + '\n');
} catch (e) {
  console.log(`✗ Modelo de resposta falhou: ${e?.message || e}`);
  console.log('  Dica: troque ANSWER_MODEL no .env (ex.: gemini-3.1-flash-lite) ou espere alguns minutos se for alta demanda.\n');
}

// 2) Sessão ao vivo (envia 1,5 s de silêncio; prova que a configuração é aceita, não que a transcrição acerta)
for (const v of liveVariants(profile.vocabulary)) {
  const result = await new Promise((resolve) => {
    let session; let opened = false; let settled = false;
    const done = (r) => { if (settled) return; settled = true; try { session?.close(); } catch { /* ok */ } resolve(r); };
    ai.live.connect({
      model: cfg.liveModel,
      config: v.config,
      callbacks: {
        onopen: () => { opened = true; },
        onmessage: () => {},
        onerror: (e) => done(`erro: ${e?.message || e}`),
        onclose: (e) => done(`fechou: ${e?.code ?? ''} ${e?.reason ?? ''}`.trim()),
      },
    }).then((s) => {
      session = s;
      const silence = Buffer.alloc(16000 * 2 * 1.5).toString('base64');
      try { s.sendRealtimeInput({ audio: { data: silence, mimeType: 'audio/pcm;rate=16000' } }); } catch (e) { done(`erro ao enviar: ${e?.message || e}`); }
      setTimeout(() => done(opened ? 'ok' : 'não abriu'), 4000);
    }).catch((e) => done(`erro ao conectar: ${e?.message || e}`));
  });
  console.log(`${result === 'ok' ? '✓' : '✗'} Transcrição ao vivo, configuração "${v.name}": ${result}`);
}
process.exit(0);
