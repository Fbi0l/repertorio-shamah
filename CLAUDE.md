# Repertório do Ministério

## O que é
PWA para a banda do ministério de louvor: lista de músicas com cifra e letra, transposição de tom, louvores/missões (sequência de músicas com o tom de cada uma), modo palco e uso offline. Acesso livre, sem login: todos da banda veem e editam.

## Stack
- Front-end: HTML, CSS e JavaScript puro (módulos ES, sem framework, sem build).
- Back-end: Supabase (só Postgres). Acesso via REST direto (`fetch`), sem a biblioteca supabase-js.
- Hospedagem: Vercel (projeto `repertorio-shamah`, plano Hobby, conta fbi0l), publica sozinho a cada push na `main`. Site oficial: https://repertorio-shamah.vercel.app/ — o GitHub Pages (https://fbi0l.github.io/repertorio-shamah/) também está ligado como cópia. Repositório: Fbi0l/repertorio-shamah.
- Configuração: `js/config.js` (URL + chave pública). Vazio = modo local (dados só no aparelho).
- Projeto Supabase: `repertorio-ministerio` (ref `jfsmjtxbejugnytgdqbf`, região sa-east-1), na organização "Ministério Shamah" da conta oministerioshamahoficial@gmail.com. Banco criado em 18/12/2026 pelo SQL Editor com `001_repertorio.sql`. O conector do Supabase do Claude está ligado a outra conta (pessoal) e não enxerga este projeto.

## Estrutura de pastas
/index.html            casca única do app (SPA com rotas por hash)
/sw.js                 service worker: rede primeiro (limite de 3 s), cache quando offline; aumentar VERSAO a cada publicação
/manifest.webmanifest  dados do PWA
/css/vidro.css         tema (variáveis) e componentes de vidro, abas, botões, diálogos
/css/app.css           layout das telas, cifra, palco e impressão
/js/app.js             rotas e telas
/js/api.js             dados: REST do Supabase + cópia offline em localStorage
/js/cifra.js           reconhece, transpõe e renderiza cifras
/js/scanner.js         lê print de cifra (OCR no aparelho) e monta acordes sobre a letra
/js/favorito.js        código do favorito "Cifra" (bookmarklet) que lê a página aberta e manda para #/receber
/js/lista.js           lê uma lista de nomes colada e acha cada música no repertório (`lerLista()`)
/js/menus.js           barra de abas com indicador deslizante
/js/tutorial.js        tutorial em passos (primeira abertura em cada aparelho e botão "?" do topo); atualizar os PASSOS quando uma função mudar
/js/util.js            esc, avisos, diálogos, download, preferências
/vendor/leitor/        Tesseract.js 7.0.0 + idioma português (Apache-2.0), carregado só ao usar "Ler print"
/supabase/migrations/  SQL versionado (fonte da verdade do banco)
/icons/                ícones do PWA (gerados da logo)
/img/                  logo do ministério
/fonts/                fontes da marca (Archivo Black, Outfit)

## Rotas
`#/` músicas · `#/m/:id?t=semitons&de=louvorId` · `#/m/novo` · `#/m/:id/editar` · `#/l` louvores · `#/l/:id` · `#/l/novo?musica=&tom=` · `#/l/lista?em=louvorId` (criar louvor de uma lista colada, ou acrescentar a um existente) · `#/l/:id/editar` · `#/palco/m/:id?t=` · `#/palco/l/:id?i=` · `#/receber?titulo=&artista=&exata=&texto=` (chegada do favorito) · `#/ajustes`

## Banco de dados (Supabase)
- `musicas` — título, artista, tom, bpm, temas (text[]), cifra (texto), link, excluida.
- `louvores` — nome, tipo (`louvor` | `missao`), data, local, observacoes, itens (jsonb `[{musica_id, tom}]`), excluido.
- `historico` — versão anterior de cada linha alterada (trigger); só visível pelo painel do Supabase.

Regras:
- RLS ligado. `anon` pode ler, cadastrar e editar; não pode apagar (DELETE/TRUNCATE revogados). "Excluir" = lixeira (`excluida`/`excluido`), restaurável em Ajustes.
- `atualizado_em` é definido por trigger e usado para evitar que uma edição sobrescreva outra (PATCH filtra pela versão).
- Limites de tamanho por CHECK (cifra até 50 mil caracteres, até 60 músicas por louvor).
- Toda mudança de banco vira nova migration em `supabase/migrations/`.
- Chave pública (anon/publishable) pode ir no front-end; `service_role`/secret nunca.

## Formato da cifra
Acordes numa linha e letra embaixo (como em sites de cifra). Música sem cifra mostra "Buscar cifra" (link de busca do Cifra Club) e "Colar cifra" (lê a área de transferência quando o navegador deixa; senão a pessoa cola no campo). `prepararColagem()` em `js/cifra.js` tira a linha `tom: X` e usa como tom da música; se o tom mudar, os louvores que usavam o tom antigo recebem esse tom no item para não mudar o que a banda toca. Ajustes lista as músicas sem cifra. "Colar cifra" (na lista e na música) aceita a página inteira copiada: `extrairDaPagina()` usa o bloco `<pre>` do HTML copiado ou, sem ele, o maior trecho de acordes próximos; "Manter tudo" desfaz o corte. Na lista, sugere a música pelo título ou cadastra uma nova. Favorito "Cifra" (Ajustes → Como trazer uma cifra, que é o tutorial): roda na página que a pessoa abriu, uma por vez, e mostra "Guardar" (área de transferência com a linha `#shamah {json}`, lida por `abrirGuardada()` no "Colar cifra") ou "Abrir no repertório"; nada é salvo sem conferir. O app nunca busca cifras sozinho em outros sites (direito autoral). Seções: `[Refrão]` ou `Intro: G D`. Acorde no meio da letra: `[G]Texto`. Linhas de tablatura (`e|--`) são preservadas e escondidas no modo letra. **O Cifra Club coloca o caractere invisível U+200B antes dos acordes**: `normalizar()`/`classificar()` em `js/cifra.js` removem esses caracteres (sem isso o tom não transpõe). No editor, trocar o tom transpõe o texto da cifra.

## Ler print (scanner)
Botão "Ler print" na lista de músicas (`acharMusica()` sugere a música pelo título lido no print; a pessoa pode trocar, e o app pede confirmação antes de substituir uma cifra existente), na música sem cifra e no editor (também aceita colar a imagem no campo do editor). `lerPrint()` em `js/scanner.js` roda no aparelho, a imagem não é enviada nem guardada: deixa a imagem em preto no branco, lê tudo, relê cada acorde isolado só com letras de acorde e alinha pela posição na imagem. Onde as duas leituras discordam, o acorde aparece em "Olhe com atenção". `juntarPrints()` acrescenta o print seguinte sem repetir linhas em comum. Nada é salvo sem a pessoa conferir. Os arquivos de `/vendor/leitor` ficam no cache `leitor-v1` do `sw.js`, separado da `VERSAO`.

## Louvor sem repetição
A mesma música não entra duas vezes no mesmo louvor: bloqueado em `adicionarMusicas()`, `escolherLouvor()` e `vListaColada()`. Todo novo jeito de adicionar deve conferir `itens` antes.

## Atualizar
Botão de setas no topo (e em Ajustes): `atualizarTudo()` sincroniza os dados e procura versão nova do app (`registro.update()`); se houver, recarrega, menos em telas de edição, onde só avisa para não perder o que foi digitado.

## Palco (teleprompter)
`vPalco` em `js/app.js`: texto sobe com `transform` passando pela linha-guia amarela (34% da altura). Toque no texto: mostra os controles se estiverem escondidos, senão pausa/continua; arrastar ajusta a posição. Contagem 3-2-1 ao começar do início, velocidade 1–20 salva por música (`vel:<id>`), A−/A+, Cifra/Letra, tom, Espelhar (para vidro de teleprompter), tela cheia, tela sempre acesa. No modo cifra as linhas não quebram: a fonte diminui sozinha até caber. Teclado/pedal: espaço pausa, ↑/↓ velocidade, ←/→ música, PageUp/PageDown, Home, Esc.

## Visual
Identidade do Ministério Shamah: **só preto, branco e amarelo** (o dono pediu sem lilás). Variáveis em `css/vidro.css`: `--cor-fundo #0a0a0a`, `--cor-texto #fff`, `--cor-destaque` e `--cor-acorde #ffc700`. Lista de louvores sem selo repetido: só aparece o selo branco "Missão" quando for missão; filtro por local (chips gerados dos locais já usados; o campo Local sugere os existentes). **Leveza**: fundo só com degradês parados e `backdrop-filter` apenas em topo, abas, barra, janelas e avisos (nunca em painel ou lista; nada de animação infinita). Vidro escuro (padrão `estilo-visual-fabio`), abas Liquid Glass com brilho amarelo; palco em superfície sólida preta.
- Logo: `img/logo-shamah.webp` (tela inicial) e `img/logo-shamah-p.webp` (cabeçalho), feitas a partir da arte enviada pelo dono (guitarra branca, SHAMAH amarelo, DEUS PRESENTE branco). Ícones do PWA em `/icons`.
- Fontes locais (OFL) em `/fonts`: Archivo Black nos títulos (lembra o SHAMAH) e Outfit no texto (lembra "Ministério de Louvor").

## Comandos
- Rodar localmente: `python3 -m http.server 8080` na raiz e abrir http://localhost:8080
- Aplicar o banco: colar `supabase/migrations/001_repertorio.sql` no SQL Editor do Supabase (ou `supabase db push`).

## Ao terminar uma mudança
1. Conferir duplicação, código morto e dependências escondidas no que foi tocado.
2. Se mudou arquivo do app: aumentar `VERSAO` em `sw.js` (e incluir arquivo novo na lista `ARQUIVOS`).
3. Testar no navegador: lista, música (transpor, letra), editor, louvor, palco e offline. Testes automáticos devem forçar `config.js` vazio (modo local) para não gravar no banco real.
4. Atualizar este CLAUDE.md se estrutura, banco ou rotas mudarem.

## Não fazer
- Não expor `service_role`. Não desligar RLS. Não liberar DELETE para `anon`.
- Não renderizar texto do usuário sem `esc()` (risco de XSS: qualquer um edita).

## Contexto extra
- Acesso sem login foi pedido pelo dono; quem tiver o link pode editar. Se houver abuso, o próximo passo é um código da banda ou login por link mágico.
- A lista completa é baixada de uma vez (até 5000 registros) e guardada no aparelho para uso offline. Edição exige internet.

Pendências e melhorias: ver GitHub Issues do repositório.
