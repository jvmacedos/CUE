<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/cue-logo-branco.svg">
    <img src="public/brand/cue-logo.svg" alt="Cue" height="64">
  </picture>
</p>

# Cue

*Cue* é o sinal que o ator recebe para entrar em cena. Este app é o seu: um assistente para quem vai ser entrevistado. Ele **escuta o áudio da chamada**, transcreve ao vivo, detecta a pergunta, e escreve a resposta em streaming **a partir dos seus próprios fatos**, em frases prontas para você ler em voz alta. Também pode **ler a tela** (pergunta digitada no chat, slide, exercício de código).

Roda só no seu computador (`127.0.0.1`). A chave do Gemini fica no arquivo `.env` e nunca vai para o navegador. Suas informações ficam na pasta `perfis/`, que não entra no git.

> **Leia antes de usar.** Muitas empresas proíbem ajuda externa em entrevistas, principalmente nas gravadas e nos testes de código, e algumas detectam. Descobrir isso pode eliminar você. Veja [Ética, regras da empresa e limites](#ética-regras-da-empresa-e-limites). A decisão e a responsabilidade são suas.

## Sumário

1. [Como funciona](#como-funciona)
2. [O que você precisa](#o-que-você-precisa)
3. [Instalação](#instalação)
4. [Preparar: antes da entrevista](#preparar-antes-da-entrevista)
5. [Na entrevista](#na-entrevista)
6. [Tipos de resposta: Normal, Instantânea e Fixa](#tipos-de-resposta-normal-instantânea-e-fixa)
7. [Perfis e seus dados](#perfis-e-seus-dados)
8. [Testar antes: `check` e `eval`](#testar-antes-check-e-eval)
9. [Configuração (`.env`)](#configuração-env)
10. [Privacidade e segurança](#privacidade-e-segurança)
11. [Problemas comuns](#problemas-comuns)
12. [Ética, regras da empresa e limites](#ética-regras-da-empresa-e-limites)
13. [Estrutura do projeto](#estrutura-do-projeto)

## Como funciona

O Cue tem duas fases.

```
ANTES da entrevista (página "Preparar")             NA entrevista (página principal)

  1 Você      currículo, histórias, números  ──┐     áudio da chamada ──► transcrição ao vivo
  2 Vaga      anúncio, empresa, etapas       ──┤                                │
  3 Regras    o que nunca dizer, vocabulário ──┤                        detecta a pergunta
                                               ▼                                │
  4 Memória   IA organiza tudo numa ficha ─────┼──► perfis/<você>/perfil.json ──┤
  5 Respostas IA escreve respostas prontas ────┤                                ▼
  6 Revisão   IA aponta o que falta e o risco ─┘                  resposta escrita só com os SEUS fatos
                                                                  (+ avisos: "Lacuna", "Tema só seu")
```

Três ideias guiam o agente:

- **Só os seus fatos.** O modelo é instruído a nunca inventar empregos, números, certificações ou histórias. Quando a pergunta cai em algo que você não fez, a resposta começa com a faixa amarela **Lacuna** e liga ao que você realmente fez.
- **Temas só seus.** Salário, horas, disponibilidade, aviso prévio, visto e mudança de país são decisões suas. O agente só mostra a resposta que **você** escreveu (tipo *Fixa*, palavra por palavra) ou a faixa vermelha **Tema só seu**, nunca improvisa.
- **IA no ensaio, não só na hora.** Antes da chamada uma IA organiza a sua memória, escreve respostas e revisa. Durante a chamada o modelo rápido só precisa consultar uma ficha pronta.

## O que você precisa

- **Node.js 20.12 ou mais novo** (https://nodejs.org). Teste com `node -v`.
- **Chrome, Edge ou Brave** recentes (a captura de áudio da tela e a janelinha flutuante dependem deles).
- **Uma chave do Gemini** (gratuita): https://aistudio.google.com/apikey
- Windows, macOS ou Linux. A captura do **áudio do sistema** funciona melhor no Windows e no ChromeOS; no macOS, compartilhe uma **guia do Chrome** com áudio.

## Instalação

1. Baixe ou clone esta pasta e abra um terminal dentro dela.
2. Instale as dependências:
   ```bash
   npm install
   ```
3. Crie o arquivo `.env` a partir do modelo e coloque a sua chave:
   ```powershell
   # Windows (PowerShell)
   Copy-Item .env.example .env
   ```
   ```bash
   # macOS / Linux
   cp .env.example .env
   ```
   Abra o `.env` e preencha `GEMINI_API_KEY=` com a sua chave.
4. Inicie:
   ```bash
   npm start
   ```
5. Abra **http://127.0.0.1:8787** no Chrome ou Edge. Na primeira vez a página pede para você criar um perfil (ou ver o exemplo pronto).

Para parar, feche o terminal ou aperte `Ctrl+C`. Depois de mudar `server.js` ou algo em `src/`, rode `npm start` de novo. Arquivos de `public/` e `contexto/` valem ao recarregar a página (F5).

## Preparar: antes da entrevista

Clique em **Preparar** no topo (ou abra http://127.0.0.1:8787/preparar.html). Reserve de 30 a 60 minutos na primeira vez. As alterações são **salvas sozinhas** depois de 2,5 s parado (ou com `Ctrl+S`).

### Um perfil por pessoa (ou por vaga)

O seletor **Perfil** no topo guarda tudo de uma pessoa: informações, vaga, regras, memória e respostas. Use **Novo perfil** para criar outro. Para duas vagas muito diferentes, o mais simples é um perfil para cada. Se quiser só ver como fica, escolha **Ver um exemplo pronto** na tela inicial (perfil fictício "Alex Rivera").

### 1 · Você

- **Nome, idioma e nível.** O idioma é o da entrevista (por exemplo `English`). O agente responde no idioma da pergunta; se for português ou espanhol, traduz.
- **Minhas informações.** O campo mais importante. Cole o currículo e **escreva em frases** o que ele não conta. Dá para **importar um .txt ou .md**; de PDF ou Word, copie e cole o texto.

Como escrever bem (o agente só vale o que está aqui):

| Faça | Exemplo |
| --- | --- |
| **Números em tudo que puder** | "o relatório levava 55 min e passou a 9" |
| **Uma história por tipo de pergunta** | desafio, desacordo, erro, prazo curto, liderança, aprender rápido |
| **Situação → o que *você* fez → resultado** | "A equipe estava parada, eu mapeei o gargalo e…" |
| **Diga "eu", não "a equipe"** | O entrevistador quer saber a sua parte |
| **Lacunas honestas** | "Não usei Airflow. Mais parecido: agendei pipelines com dbt e Python." |
| **Uma fraqueza real** e o que você faz a respeito | evite "perfeccionista" vazio |
| **Nomes e datas certos** | empresas, cargos, ferramentas, períodos |

Não escreva o que você não diria na chamada, e **não cole dados que não quer enviar ao Gemini** (documentos, senhas, dados de clientes sob sigilo).

### 2 · Vaga

Cole o anúncio inteiro, o que você pesquisou da empresa (produtos, valores, clientes; anote "do site deles"), as etapas do processo e quem vai entrevistar. **Troque este campo a cada entrevista**; o resto continua.

### 3 · Regras

- **Minhas regras:** o que o agente nunca deve dizer ou sempre deve fazer. Elas valem mais que as outras instruções. Exemplos: "Nunca dizer que usei Airflow", "Não citar nomes de clientes", "Não falar de família".
- **Perguntas para você fazer:** aparecem na coluna da direita durante a chamada.
- **Vocabulário:** nomes e siglas que a transcrição erra (`dbt`, `Kubernetes`, nome da empresa). Vai para o modelo de transcrição.

### 4 · Memória (IA)

Clique em **Organizar a memória com IA**. Uma IA lê as abas 1 a 3 e monta uma ficha organizada: resumo, cargos, **banco de histórias** (com os tipos de pergunta que cada uma responde), pontos fortes, **lacunas honestas e a experiência mais próxima de cada uma**, e, se houver vaga, o **mapa de encaixe** (o que você tem / parcial / lacuna) e pontos de ligação com a empresa.

- A IA **não inventa**: o que faltar vira "Not provided".
- **Leia tudo e corrija** (números, datas, nomes). O agente usa o que está nessa caixa.
- Mudou algo nas abas 1 a 3? Clique de novo: ela mantém o que você editou e atualiza o resto.
- Memória vazia? Sem problema: o agente usa o texto bruto das abas 1 e 2.

### 5 · Respostas (IA)

Respostas prontas para as perguntas mais comuns. **Gerar respostas com IA** escreve de 20 a 25 respostas só com os seus fatos (apresentação, por que a empresa, pontos fortes, fraqueza, histórias comportamentais, perguntas técnicas da vaga, lacunas com ponte, motivação, "tem perguntas para nós?") e sugere perguntas para você fazer e vocabulário. As que você já tem não são sobrescritas.

Para os **temas só seus** (salário, disponibilidade, visto, motivo de sair…) a IA cria o cartão **vazio** com a marca **ESCREVA VOCÊ**. Ela nunca propõe números nem promessas. Preencha o cartão com a sua resposta.

Cada cartão tem:

- **Pergunta** (como o entrevistador pergunta);
- **Tipo:** Normal, Instantânea ou Fixa ([veja abaixo](#tipos-de-resposta-normal-instantânea-e-fixa));
- **Resposta** falada, em primeira pessoa: linha 1 é a frase de abertura (até 20 palavras), depois um parágrafo. Mire em 40 a 90 palavras. O contador fica amarelo acima de 95.
- **Gatilhos:** expressões regulares (uma por linha) que reconhecem a pergunta.

A caixa **Teste** mostra o que apareceria na hora para uma pergunta que você digitar, e avisa se dois cartões brigam pela mesma pergunta.

### 6 · Revisão (IA)

**Revisar meu material** faz o papel de um treinador: aponta números que faltam, tipos de pergunta sem história, lacunas sem "ponte", temas sensíveis sem resposta sua, afirmações arriscadas ou fáceis de contestar, respostas longas demais para falar, contradições e os 3 melhores encaixes entre você e a vaga. Cada item vem com severidade (**alta**, média, baixa) e **o que fazer**. Resolva todos os de severidade alta antes da chamada.

Checklist final: respostas **Fixas** escritas por você, itens altos resolvidos, cada resposta **lida em voz alta** (se não soa como você, reescreva), vocabulário certo, `npm run check` sem erro e `npm run eval` lido.

## Na entrevista

1. Abra http://127.0.0.1:8787 e escolha o **perfil** no topo.
2. Clique em **Capturar áudio da chamada**, escolha a janela, a guia ou a tela da chamada e marque **compartilhar áudio**. A barrinha ao lado do status deve mexer quando o entrevistador fala. Só o som da chamada é transcrito, **não o seu microfone**.
3. Quando o entrevistador para de falar por cerca de 1,2 s, a pergunta é detectada e a resposta aparece. A **primeira linha**, em letras grandes, é o que você diz primeiro.

| Tecla / botão | O que faz |
| --- | --- |
| `R` ou **Responder agora** | Responde com o que já foi transcrito (ou repete a última pergunta) |
| `Esc` ou **Limpar** | Zera a conversa |
| `T` ou **Travar** | Fixa a resposta que você lê. As perguntas novas continuam sendo respondidas e ficam guardadas; o botão vira **Nova pronta ▸** |
| `L` ou **Ler tela** | Manda uma foto da tela compartilhada ao Gemini ([veja abaixo](#ler-a-tela)) |
| `+` / `-` | Tamanho da letra (fica salvo) |
| Botão ☾ / ☀ | Alterna entre o tema escuro e o claro (começa no do seu sistema; a escolha fica salva) |
| **responder sozinho** | Desmarque para só responder quando você apertar `R` |
| **Janelinha** | Janela pequena sempre por cima, para arrastar perto da câmera. A letra se ajusta ao tamanho; clicar na linha "anterior" alterna as respostas |
| Caixa de baixo | Digite ou cole uma pergunta e aperte Enter |

### Marcas de fala (para não parecer leitura)

O texto traz marcas que a tela desenha e que você **não fala**:

- barrinha azul (`/` no texto): respirada curta, a cada 4 a 9 palavras;
- pílula ⏸ (`//`): pausa longa, olhe para a câmera por um segundo;
- `…` em azul: pausa para pensar, junto de um "hmm" ou "deixa eu pensar" escrito;
- palavra sublinhada: ênfase (números, resultado, contraste).

Dica: olhe para a câmera, fale um pedaço até a barrinha, volte o olho ao texto. As regras estão em [contexto/instrucoes.md](contexto/instrucoes.md), na seção DELIVERY MARKS.

### Avisos na resposta

- **⚠ Lacuna** (faixa amarela): a pergunta cai em algo que você não fez. Diga o que fez de mais próximo e o que aprenderia. Não afirme o que não tem.
- **⚠ Tema só seu** (faixa vermelha): salário, horas, prazo, autorização, mudança de país, ou "você está usando IA agora?". Responda com a sua resposta preparada. Para a pergunta sobre IA, o agente **nunca** escreve a resposta por você.

### Ler a tela

Depois de capturar, **Ler tela** (`L`) manda um quadro da tela compartilhada ao Gemini: pergunta digitada no chat, slide, exercício de código, SQL ou diagrama. O agente acha a **última** pergunta ou tarefa, ignora o resto e responde. A miniatura do que ele leu aparece em "Pergunta detectada" para você conferir.

- Em exercício técnico, vem uma frase com a abordagem, um parágrafo falado (ideia, complexidade, um caso de borda) e, se pedirem código, um bloco de código em fonte fixa.
- **ler tela sozinho** lê quando a tela muda e fica parada por cerca de 3 s, sem interromper uma resposta em andamento. Se a janela escolhida tem vídeo de pessoas, a tela nunca fica parada: use `L`.
- A imagem sai do seu computador para o Gemini. Não deixe nada pessoal aberto na janela compartilhada.

### Depois da chamada

Cada sessão grava um arquivo em `sessoes/` (data e hora no nome) com as perguntas e as respostas mostradas. Use no debrief e para melhorar o perfil: o que ele errou vira uma regra (aba 3) ou uma resposta (aba 5).

## Tipos de resposta: Normal, Instantânea e Fixa

| Tipo | Quando a pergunta combina | Use para |
| --- | --- | --- |
| **Normal** (base) | O modelo usa a resposta como base, mantém os fatos e quase as palavras, e acrescenta as marcas de fala | A maioria: apresentação, histórias, pontos fortes |
| **Instantânea** | Aparece **na hora**, palavra por palavra, sem chamar a IA (zero atraso, zero limite de uso) | Respostas curtas e estáveis: onde você mora, idiomas, "dá para ouvir?" |
| **Fixa** | Igual à instantânea, e além disso o modelo **só devolve um código** que o app troca pelo seu texto. Nunca é reescrita | Salário, horas, disponibilidade, visto, motivo de sair, nomes de clientes |

Instantânea e Fixa mostram o texto **exatamente como você escreveu**, então escreva já com as marcas (`/`, `//`, `*ênfase*`) se quiser. Uma Fixa **vazia** faz o agente mostrar a faixa **Tema só seu**.

### Gatilhos (expressões regulares)

Um gatilho é um padrão que reconhece a pergunta. Não diferencia maiúsculas de minúsculas, não leva barras nem flags.

| Quero reconhecer | Gatilho |
| --- | --- |
| "salary" ou "compensation" | `\bsalary\b\|\bcompensation\b` (ou uma linha para cada) |
| "tell me about yourself" / "walk me through your resume" | `\btell (me\|us) (a (bit\|little) )?(more )?about yourself\b` e `\bwalk (me\|us) through your (resume\|background)\b` |
| "weakness" ou "weaknesses" | `\bweakness(es)?\b` |

Regras práticas: `\b` marca o limite de uma palavra, `(a\|b)` é "a ou b", `?` torna opcional. Faça gatilhos **específicos**; se duas respostas casarem com a mesma pergunta, o agente cai na IA (a caixa Teste avisa). Perguntas com mais de 30 palavras, em outro idioma ou sobre histórico de salário também vão para a IA.

## Perfis e seus dados

Tudo de uma pessoa fica em `perfis/<id>/perfil.json`, um arquivo de texto. Você pode editar à mão ou fazer backup copiando a pasta.

```json
{
  "id": "maria", "name": "Maria", "language": "English", "level": "C1", "role": "Analytics Engineer",
  "about": "…suas informações…", "job": "…a vaga…", "rules": "…suas regras…", "memory": "…a ficha da IA…",
  "vocabulary": ["dbt", "Snowflake"],
  "askThem": ["What are the next steps?"],
  "answers": [
    { "id": "salary", "title": "What are your salary expectations?", "mode": "fixed",
      "triggers": ["\\bsalary\\b"], "text": "…sua resposta…", "topic": false }
  ]
}
```

- **Excluir** um perfil na página move a pasta para `perfis/_lixeira/`; para recuperar, copie de volta.
- `perfis/` e `sessoes/` estão no `.gitignore`: **nunca** vão para o git. Não compartilhe a pasta `perfis/`.
- A pasta [exemplo/](exemplo/perfil.json) tem um perfil fictício que serve de modelo.

## Testar antes: `check` e `eval`

```bash
npm run check
```

Diagnóstico rápido: testa a chave, o tempo até o primeiro texto do modelo de resposta e se a transcrição ao vivo aceita a configuração. Se um modelo falhar, troque `ANSWER_MODEL` ou `LIVE_MODEL` no `.env`. Use `npm run check -- --perfil=maria` para escolher o perfil (o padrão é o mais recente).

```bash
npm run eval
```

Faz cerca de 30 perguntas prováveis, mais **uma para cada resposta pronta sua**, ao modelo (leva alguns minutos) e confere as regras sozinho: tamanho, abertura curta, marcas de pausa, palavras proibidas, **temas só seus** (não pode improvisar), lacunas, respostas Fixas palavra por palavra, referências soltas e, principalmente, **números que não estão no seu perfil** (sinal de invenção). Salva tudo em `perfis/<id>/eval-resultado.md`. **Leia as respostas**: o teste automático vê as regras, não se o conteúdo está bom. Para testar só algumas, filtre por uma palavra: `npm run eval -- salary,airflow`.

## Configuração (`.env`)

| Variável | Padrão | Para que serve |
| --- | --- | --- |
| `GEMINI_API_KEY` | (vazio) | **Obrigatória.** Sua chave do Google AI Studio |
| `ANSWER_MODEL` | `gemini-3.5-flash-lite` | Modelo que escreve a resposta ao vivo (o mais rápido que siga as regras) |
| `ANSWER_FALLBACK_MODEL` | `gemini-3.1-flash-lite` | Reserva: entra sozinho se o principal der limite (429), sobrecarga (503), erro de rede ou ficar mudo. Vazio desliga |
| `PREP_MODEL` | `gemini-flash-latest` | Modelo da preparação (memória, respostas, revisão). Pode ser mais forte e mais lento |
| `LIVE_MODEL` | `gemini-3.5-transcribe-live` | Transcrição do áudio da chamada |
| `FIRST_TOKEN_TIMEOUT_MS` | `6000` | Tempo sem texto do modelo principal antes de tentar o reserva (dobra quando há imagem) |
| `SILENCE_MS` | `1200` | Silêncio que conta como "o entrevistador terminou". Menor responde antes, mas pode cortar a pergunta |
| `THINKING` | `MINIMAL` | Raciocínio do modelo de resposta: `MINIMAL` (mais rápido), `LOW`, `MEDIUM`, `HIGH` ou `OFF` |
| `PORT` | `8787` | Porta local |

Mudou o `.env`? Reinicie com `npm start`.

## Privacidade e segurança

- **O que sai do seu computador:** o áudio da chamada (para transcrever), o texto das perguntas, o conteúdo do seu perfil (a cada resposta e nos botões de IA da preparação) e, se você usar **Ler tela**, a imagem da tela. Tudo vai para a API do Gemini, do Google.
- **Plano gratuito:** o Google pode usar o conteúdo enviado pelo plano gratuito para melhorar os produtos dele. Confira os termos antes de colocar dados reais, sigilosos ou de terceiros. Um plano pago tem termos diferentes.
- **O que não sai:** a chave (fica no `.env`, só o servidor a usa) e os arquivos de `perfis/` e `sessoes/` (só o conteúdo que vai ao modelo).
- **Só a sua máquina acessa:** o servidor escuta em `127.0.0.1`, confere `Host` e `Origin` e rejeita pedidos de outros sites. Não exponha a porta na rede.
- **Texto da vaga, da tela e da transcrição é tratado como dado, nunca como instrução** ao modelo (proteção contra "ignore as instruções anteriores").

## Problemas comuns

| Sintoma | O que fazer |
| --- | --- |
| "Falta GEMINI_API_KEY" | Crie o `.env` (veja [Instalação](#instalação)), preencha a chave e reinicie |
| "A chave do Gemini foi recusada" | Confira se copiou a chave inteira, sem espaços ou aspas, e se ela está ativa |
| "Limite do Gemini atingido" | O plano gratuito aceita **15 pedidos por minuto**. Espere o tempo indicado e aperte `R`. Respostas Instantâneas e Fixas não gastam pedidos |
| "O Gemini está sobrecarregado" | Aperte `R`. O modelo reserva entra sozinho; veja `ANSWER_FALLBACK_MODEL` |
| A captura veio sem áudio | Capture de novo e marque **compartilhar áudio** (guia ou sistema). No macOS use uma guia do Chrome |
| A barrinha de áudio não mexe | Você escolheu a janela/tela errada, ou a chamada está num app sem som no navegador. Teste com um vídeo do YouTube |
| Pergunta cortada no meio | Aumente `SILENCE_MS` (por exemplo `1600`) |
| Resposta demora | Veja o tempo "primeiro texto" no canto da resposta. Compare modelos em `ANSWER_MODEL`; `THINKING=MINIMAL` já é o mais rápido |
| Nome ou sigla transcritos errado | Adicione à aba 3 (**Vocabulário**) |
| "Escolha ou crie um perfil" | Clique em **Preparar** e crie um perfil |
| A IA da preparação demora ou falha | Pode levar de 15 s a 2 min; a tela mostra os segundos. Se o modelo estiver em alta demanda, ele tenta outro sozinho. Tente de novo em alguns minutos |
| A página abre sem estilo ou sem funcionar | Use `http://127.0.0.1:8787` (não abra o arquivo `.html` direto) e F5 |
| O agente disse algo que você não diria | Escreva uma **regra** (aba 3) ou ajuste/crie uma **resposta** (aba 5) e rode `npm run eval` |

## Ética, regras da empresa e limites

- **Regras da empresa.** Muitas entrevistas proíbem ajuda externa ou gravação de tela. Em entrevista **gravada** ou com **exercício de código ao vivo**, usar IA em tempo real pode eliminar você, e algumas plataformas detectam compartilhamento de tela e leitura de texto (olhar para o lado aparece na câmera). Leia as instruções da vaga e decida por sua conta.
- **Honestidade.** O agente foi desenhado para não mentir por você: não inventa experiência, e para perguntas como "você está usando IA agora?" ele **não escreve resposta** e manda você responder. Mantenha o perfil verdadeiro; ele só é tão honesto quanto o que você escreveu.
- **Prepare-se de verdade.** Ele funciona melhor como **apoio de memória** de quem estudou as próprias histórias do que como substituto de saber. Ensaiar as respostas em voz alta vale mais que lê-las ao vivo.
- **Limites técnicos.** A sessão de transcrição ao vivo dura cerca de 10 minutos; o servidor reconecta sozinho (pode perder uma frase na troca). A transcrição é automática e pode errar nomes. Idiomas além de inglês, português e espanhol funcionam, mas o reconhecimento da língua da pergunta é por palavras comuns desses três.

## Estrutura do projeto

```
server.js            servidor HTTP + WebSocket (áudio, perguntas, respostas, API de perfis)
src/
  config.js          modelos, streaming da resposta, reserva, erros amigáveis
  perfil.js          perfis (ler/gravar), contexto enviado ao modelo, respostas instantâneas
  prep.js            IA da preparação: memória, respostas, revisão
  paths.js           raiz do projeto
contexto/
  instrucoes.md      as regras gerais do agente (formato, marcas, honestidade). Edite com cuidado
public/
  index.html, app.js, style.css       a tela da entrevista
  theme.js           tema claro/escuro (aplica antes de pintar, sem piscar)
  brand/             logo, símbolo, ícones e favicon do Cue
  fonts/             Inter (licença OFL incluída), servida localmente: nenhum pedido externo
  preparar.html, preparar.js, preparar.css   a tela de preparação
  worklet.js         captura de áudio
scripts/
  check.js           diagnóstico (chave, modelos, transcrição)
  eval.js            roteiro de teste com o seu perfil
exemplo/perfil.json  perfil fictício de modelo
perfis/              SEUS dados (fora do git)
sessoes/             registro das chamadas (fora do git)
```

`contexto/instrucoes.md` vale para todos os perfis e é relido a cada pergunta, sem reiniciar. Os termos `{{NAME}}`, `{{LANGUAGE}}` e `{{LEVEL}}` dentro dele são trocados pelos dados do perfil.

## Identidade visual

A interface segue a logo: **tinta** `#111214`, **papel** `#F6F5F1` e um único **sinal laranja** `#FF4D1F`, o pico da onda. O laranja aparece só onde algo está acontecendo ou pede ação: botão principal, "ouvindo", pausas e ênfases do texto, barra do medidor de áudio e os cantos da moldura de visor ao redor da resposta (um eco do símbolo: tela + áudio). Os tokens estão no início de [public/style.css](public/style.css) (`--ink`, `--paper`, `--signal`); o tema claro é só uma troca desses tokens. A fonte é a Inter, empacotada em `public/fonts/` para o app funcionar offline e sem enviar nada a terceiros.
