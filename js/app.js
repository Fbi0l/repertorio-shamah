import * as api from './api.js';
import * as cifra from './cifra.js';
import { NOME_MINISTERIO } from './config.js';
import { atualizarAbas } from './menus.js';
import { lerLista } from './lista.js';
import { codigoFavorito, abrirGuardada } from './favorito.js';
import { lerPrint, juntarPrints, acharMusica, tirarCabecalho } from './scanner.js';
import { tutorialNaPrimeiraVez } from './tutorial.js';
import { esc, semAcento, aviso, confirmar, abrirDialogo, baixarArquivo, nomeArquivo, formatarData, formatarDataHora, pref } from './util.js';

const main = document.getElementById('conteudo');
const statusEl = document.getElementById('status');
const ic = (nome) => `<svg class="ic" aria-hidden="true"><use href="#i-${nome}"/></svg>`;

let limpezas = [];
let aoMudarDados = null; // cada tela diz como se atualizar quando os dados mudam
let instalador = null; // evento beforeinstallprompt
const filtrosMusicas = { q: '', tom: '', tema: '' };
let filtroLocal = ''; // '' = todos os locais

const TIPOS = { louvor: 'Louvor', missao: 'Missão' };
const porTitulo = (a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR', { sensitivity: 'base' });
const hoje = () => new Date().toLocaleDateString('sv-SE'); // AAAA-MM-DD no fuso do aparelho

// ---------- Rotas ----------
const ROTAS = [
  [/^\/?$/, vMusicas],
  [/^\/m\/novo$/, (p) => vEditorMusica(p, null)],
  [/^\/m\/([\w-]+)\/editar$/, vEditorMusica],
  [/^\/m\/([\w-]+)$/, vMusica],
  [/^\/l$/, vLouvores],
  [/^\/l\/lista$/, vListaColada],
  [/^\/l\/novo$/, (p) => vEditorLouvor(p, null)],
  [/^\/l\/([\w-]+)\/editar$/, vEditorLouvor],
  [/^\/l\/([\w-]+)$/, vLouvor],
  [/^\/palco\/m\/([\w-]+)$/, (p, id) => vPalco(p, { musicaId: id })],
  [/^\/palco\/l\/([\w-]+)$/, (p, id) => vPalco(p, { louvorId: id })],
  [/^\/receber$/, vReceber],
  [/^\/ajustes$/, vAjustes],
];

function rotear(manterPosicao = false) {
  limpezas.forEach((f) => f());
  limpezas = [];
  aoMudarDados = null;
  main.classList.toggle('sem-entrada', manterPosicao);
  const [caminho, qs] = (location.hash.slice(1) || '/').split('?');
  const params = new URLSearchParams(qs || '');
  document.body.classList.toggle('em-palco', caminho.startsWith('/palco'));
  const rota = ROTAS.find(([re]) => re.test(caminho));
  if (rota) rota[1](params, ...caminho.match(rota[0]).slice(1));
  else naoEncontrado('Página não encontrada.');
  atualizarAbas(caminho);
  if (manterPosicao) return;
  window.scrollTo(0, 0);
  main.focus({ preventScroll: true });
}

function naoEncontrado(msg) {
  // Os dados podem ainda estar chegando (primeira visita por um link direto): tenta de novo quando chegarem.
  aoMudarDados = () => rotear(true);
  main.innerHTML = `<section class="pagina"><div class="painel vidro vazio">
    <p>${esc(msg)}</p><a class="btn" href="#/">${ic('voltar')} Voltar às músicas</a></div></section>`;
}

// Em conflito, o editor passa a usar a versão nova como base: salvar de novo substitui
// a versão da outra pessoa (que continua guardada no histórico do banco).
function conflitoNoEditor(err, atualizarBase) {
  if (!err.conflito) return err.message;
  atualizarBase();
  return 'Alguém da banda salvou esta mesma página enquanto você editava. Se tocar em Salvar de novo, a sua versão substitui a dela (a anterior fica guardada no histórico).';
}

function botaoCarregando(botao, carregando) {
  botao.disabled = carregando;
  botao.classList.toggle('carregando', carregando);
}

// ---------- Opções de tom ----------
function ehMenor(tom) {
  return /^[A-G][#b]?m(?!aj)/.test(tom || '');
}

function opcoesTom(selecionado, { base = null, vazio = 'Sem tom' } = {}) {
  const grupo = (rotulo, lista) =>
    `<optgroup label="${rotulo}">${lista.map((t) => `<option ${t === selecionado ? 'selected' : ''}>${t}</option>`).join('')}</optgroup>`;
  let html = `<option value="" ${!selecionado ? 'selected' : ''}>${esc(vazio)}</option>`;
  const todos = [...cifra.TONS_MAIORES, ...cifra.TONS_MENORES];
  if (selecionado && !todos.includes(selecionado)) html += `<option selected>${esc(selecionado)}</option>`;
  if (base) html += grupo(ehMenor(base) ? 'Menores' : 'Maiores', ehMenor(base) ? cifra.TONS_MENORES : cifra.TONS_MAIORES);
  else html += grupo('Maiores', cifra.TONS_MAIORES) + grupo('Menores', cifra.TONS_MENORES);
  return html;
}

function primeiroAcorde(texto) {
  for (const linha of String(texto || '').split('\n')) {
    if (cifra.classificar(linha) === 'acordes') {
      const t = linha.trim().split(/\s+/).find(cifra.ehAcorde);
      if (t) return t.replace(/[()]/g, '').match(/^[A-G][#b]?m?(?!aj)/)?.[0] || '';
    }
  }
  return '';
}

function textoMusica(m, semitons, modo) {
  const bemol = cifra.usarBemol(m.tom, semitons, m.cifra);
  const tom = cifra.transporTom(m.tom, semitons);
  const cab = [m.titulo + (m.artista ? ' — ' + m.artista : ''), tom ? 'Tom: ' + tom : ''].filter(Boolean).join('\n');
  return cab + '\n\n' + cifra.textoParaBaixar(cifra.transporTexto(m.cifra, semitons, bemol), modo).trim() + '\n';
}

// ---------- Músicas ----------
function vMusicas() {
  main.innerHTML = `<section class="pagina">
    <img class="hero-logo" src="img/logo-shamah.webp" alt="Ministério de Louvor Shamah — Deus presente" width="840" height="315" decoding="async">
    <div class="cab-pagina">
      <div><p class="sobretitulo">${esc(NOME_MINISTERIO)}</p><h1>Músicas</h1></div>
      <div class="acoes-lista"><button class="btn" id="colar-pagina">${ic('colar')} Colar cifra</button>
        <button class="btn" id="ler-print">${ic('scanner')} Ler print</button>
        <a class="btn btn-primario" href="#/m/novo">${ic('mais')} Nova música</a></div>
    </div>
    <div class="painel vidro filtros">
      <label class="busca">${ic('busca')}<span class="sr">Buscar música</span>
        <input type="search" id="q" placeholder="Nome, artista, tema ou trecho da letra" value="${esc(filtrosMusicas.q)}" autocomplete="off" enterkeyhint="search"></label>
      <div class="linha-filtros">
        <label class="campo-mini">Tom <select id="f-tom"></select></label>
        <label class="campo-mini">Tema <select id="f-tema"></select></label>
      </div>
    </div>
    <p class="contagem" id="contagem" aria-live="polite"></p>
    <ul class="lista painel vidro" id="lista"></ul>
  </section>`;

  main.querySelector('#colar-pagina').addEventListener('click', () => colarCifra(null));
  main.querySelector('#ler-print').addEventListener('click', () => colarCifra(null, true));
  const q = main.querySelector('#q');
  const fTom = main.querySelector('#f-tom');
  const fTema = main.querySelector('#f-tema');

  function atualizar() {
    const todas = api.musicas().sort(porTitulo);
    const tons = [...new Set(todas.map((m) => m.tom).filter(Boolean))].sort();
    const temas = [...new Set(todas.flatMap((m) => m.temas || []))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    fTom.innerHTML = `<option value="">Todos</option>` + tons.map((t) => `<option ${t === filtrosMusicas.tom ? 'selected' : ''}>${esc(t)}</option>`).join('');
    fTema.innerHTML = `<option value="">Todos</option>` + temas.map((t) => `<option ${t === filtrosMusicas.tema ? 'selected' : ''}>${esc(t)}</option>`).join('');

    const termo = semAcento(filtrosMusicas.q.trim());
    const achadas = todas.filter((m) => {
      if (filtrosMusicas.tom && m.tom !== filtrosMusicas.tom) return false;
      if (filtrosMusicas.tema && !(m.temas || []).includes(filtrosMusicas.tema)) return false;
      if (!termo) return true;
      return semAcento([m.titulo, m.artista, (m.temas || []).join(' '), m.cifra].join(' ')).includes(termo);
    });

    const lista = main.querySelector('#lista');
    main.querySelector('#contagem').textContent = todas.length ? `${achadas.length} de ${todas.length} música${todas.length > 1 ? 's' : ''}` : '';
    if (!todas.length) {
      const msg = !api.modoLocal && !api.obter().sincronizadoEm ? 'Carregando o repertório…' : 'Nenhuma música ainda. Toque em “Nova música” para cadastrar a primeira.';
      lista.innerHTML = `<li class="vazio">${msg}</li>`;
      return;
    }
    lista.innerHTML = achadas.length
      ? achadas
          .map(
            (m) => `<li><a class="item" href="#/m/${m.id}">
              <span class="item-txt"><span class="item-tit">${esc(m.titulo)}</span>
              <span class="item-sub">${esc([m.artista, ...(m.temas || [])].filter(Boolean).join(' · '))}</span></span>
              ${m.cifra.trim() ? '' : '<span class="pill-sem">sem cifra</span>'}
              ${m.tom ? `<span class="pill-tom" title="Tom">${esc(m.tom)}</span>` : ''}
              ${ic('seta')}</a></li>`
          )
          .join('')
      : `<li class="vazio">Nada encontrado com esses filtros.</li>`;
  }

  q.addEventListener('input', () => {
    filtrosMusicas.q = q.value;
    atualizar();
  });
  fTom.addEventListener('change', () => {
    filtrosMusicas.tom = fTom.value;
    atualizar();
  });
  fTema.addEventListener('change', () => {
    filtrosMusicas.tema = fTema.value;
    atualizar();
  });
  aoMudarDados = atualizar;
  atualizar();
}

function vMusica(params, id) {
  const m = api.musica(id);
  if (!m || m.excluida) return naoEncontrado('Música não encontrada (pode ter ido para a lixeira).');
  let semitons = Number(params.get('t')) || 0;
  let modo = pref.ler('modo', 'cifra');
  let fonte = pref.ler('fonte', 16);
  const deLouvor = params.get('de');
  const voltar = deLouvor && api.louvor(deLouvor) ? `#/l/${deLouvor}` : '#/';

  main.innerHTML = `<section class="pagina">
    <a class="voltar" href="${voltar}">${ic('voltar')} ${deLouvor ? 'Voltar ao louvor' : 'Músicas'}</a>
    <header class="cab-musica">
      <h1>${esc(m.titulo)}</h1>
      <p class="item-sub">${esc(m.artista || '')}${m.bpm ? ` · ${m.bpm} BPM` : ''}</p>
      ${(m.temas || []).length ? `<p class="chips">${m.temas.map((t) => `<span class="chip">${esc(t)}</span>`).join('')}</p>` : ''}
    </header>
    <div class="barra vidro nao-imprimir" role="toolbar" aria-label="Controles da cifra">
      <div class="grupo" role="group" aria-label="Tom">
        <button class="btn-ic" data-acao="menos" aria-label="Descer meio tom">${ic('menos')}</button>
        <output class="tom-atual" id="tom" aria-live="polite"></output>
        <button class="btn-ic" data-acao="mais" aria-label="Subir meio tom">${ic('mais')}</button>
        <button class="btn btn-mini" data-acao="original">Original</button>
      </div>
      <div class="grupo segmentado" role="group" aria-label="Exibição">
        <button data-modo="cifra">Cifra</button><button data-modo="letra">Letra</button>
      </div>
      <div class="grupo" role="group" aria-label="Tamanho da letra">
        <button class="btn-ic" data-acao="fonte-" aria-label="Diminuir letra">A−</button>
        <button class="btn-ic" data-acao="fonte+" aria-label="Aumentar letra">A+</button>
      </div>
      <div class="grupo acoes-musica">
        <button class="btn btn-primario" data-acao="palco">${ic('palco')} Palco</button>
        <button class="btn" data-acao="louvor">${ic('lista')} Pôr num louvor</button>
        <button class="btn-ic" data-acao="baixar" aria-label="Baixar em texto" title="Baixar (.txt)">${ic('baixar')}</button>
        <button class="btn-ic" data-acao="imprimir" aria-label="Imprimir ou salvar PDF" title="Imprimir / PDF">${ic('imprimir')}</button>
        <a class="btn" href="#/m/${m.id}/editar">${ic('editar')} Editar</a>
        ${m.link ? `<a class="btn-ic" href="${esc(m.link)}" target="_blank" rel="noopener noreferrer" aria-label="Ouvir a referência" title="Referência">${ic('ouvir')}</a>` : ''}
      </div>
    </div>
    <div class="painel vidro painel-cifra">
      <p class="so-impressao" id="tom-impressao"></p>
      <div class="cifra" id="cifra"></div>
    </div>
  </section>`;

  const elCifra = main.querySelector('#cifra');
  const elTom = main.querySelector('#tom');

  function desenhar() {
    const bemol = cifra.usarBemol(m.tom, semitons, m.cifra);
    elCifra.innerHTML = m.cifra.trim()
      ? cifra.renderizarCifra(cifra.transporTexto(m.cifra, semitons, bemol), modo)
      : `<div class="sem-cifra">
          <p><strong>Esta música ainda não tem cifra.</strong><br>${(m.temas || []).includes('conferir versão') ? 'Confira se a versão do link é a que a banda toca, ' : 'Abra a cifra, '}copie a página inteira e toque em “Colar cifra”. Se tiver só o print da tela, toque em “Ler print”.</p>
          <div class="acoes acoes-centro">
            <a class="btn" href="${esc(linkBusca(m))}" target="_blank" rel="noopener noreferrer">${ic('busca')} ${/[?&]q=/.test(linkBusca(m)) ? 'Buscar cifra' : 'Abrir cifra'}</a>
            <button class="btn" data-acao="print">${ic('scanner')} Ler print</button>
            <button class="btn btn-primario" data-acao="colar">${ic('colar')} Colar cifra</button>
          </div></div>`;
    elCifra.classList.toggle('modo-letra', modo === 'letra');
    elCifra.style.setProperty('--fs', fonte + 'px');
    const tom = cifra.transporTom(m.tom, semitons);
    elTom.textContent = m.tom ? tom : semitons ? (semitons > 0 ? '+' : '') + semitons : '—';
    elTom.title = semitons ? `Original: ${m.tom || '?'}` : 'Tom original';
    elTom.classList.toggle('mudado', semitons !== 0);
    main.querySelector('#tom-impressao').textContent = tom ? 'Tom: ' + tom : '';
    main.querySelectorAll('[data-modo]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.modo === modo));
  }

  elCifra.addEventListener('click', (e) => {
    if (e.target.closest('[data-acao="colar"]')) colarCifra(m.id);
    if (e.target.closest('[data-acao="print"]')) colarCifra(m.id, true);
  });

  main.querySelector('.barra').addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.modo) {
      modo = b.dataset.modo;
      pref.gravar('modo', modo);
    }
    const acao = b.dataset.acao;
    if (acao === 'menos') semitons = semitons <= -11 ? 0 : semitons - 1;
    if (acao === 'mais') semitons = semitons >= 11 ? 0 : semitons + 1;
    if (acao === 'original') semitons = 0;
    if (acao === 'fonte-') fonte = Math.max(11, fonte - 1);
    if (acao === 'fonte+') fonte = Math.min(32, fonte + 1);
    if (acao?.startsWith('fonte')) pref.gravar('fonte', fonte);
    if (acao === 'palco') {
      location.hash = `#/palco/m/${m.id}?t=${semitons}`;
      return; // senão o replaceState abaixo desfaz a troca de tela
    }
    if (acao === 'baixar') {
      const tom = cifra.transporTom(m.tom, semitons);
      baixarArquivo(`${nomeArquivo(m.titulo)}${tom ? '-' + nomeArquivo(tom) : ''}${modo === 'letra' ? '-letra' : ''}.txt`, textoMusica(m, semitons, modo));
    }
    if (acao === 'imprimir') window.print();
    if (acao === 'louvor') escolherLouvor(m, semitons);
    // Guarda o tom no endereço para quem atualizar a página não perder.
    history.replaceState(null, '', `#/m/${m.id}?${new URLSearchParams({ ...(semitons ? { t: semitons } : {}), ...(deLouvor ? { de: deLouvor } : {}) })}`.replace(/\?$/, ''));
    desenhar();
  });

  aoMudarDados = () => {
    const nova = api.musica(id);
    if (!nova || nova.excluida || nova.atualizado_em !== m.atualizado_em) rotear(true);
  };
  desenhar();
}

function linkBusca(m) {
  if (m.link && /cifraclub\.com\.br/.test(m.link)) return m.link;
  return 'https://www.cifraclub.com.br/?q=' + encodeURIComponent([m.titulo, m.artista].filter(Boolean).join(' '));
}

// ---------- Ler print ----------
const htmlScanner = () => `<div class="scanner">
    <label class="btn">${ic('scanner')} Escolher print<input class="sr" type="file" accept="image/*" multiple></label>
    <p class="item-sub" role="status">Escolha um ou mais prints, na ordem da música. Corte a imagem para ficar só o nome da música e a cifra.</p>
    <details hidden><summary>Ver o print para conferir</summary><div class="scanner-prints"></div></details>
  </div>`;

// Liga o bloco "Ler print" a um campo de texto: a cifra lida entra no fim do que já existe.
// Também aceita colar a imagem direto no campo.
function ligarScanner(raiz, campo) {
  const bloco = raiz.querySelector('.scanner');
  const entrada = bloco.querySelector('input');
  const situacao = bloco.querySelector('[role=status]');
  const conferir = bloco.querySelector('details');
  let lendo = false;

  async function ler(arquivos) {
    if (lendo || !arquivos.length) return;
    lendo = true;
    entrada.disabled = true;
    bloco.classList.add('lendo');
    const duvidas = [];
    let repetidas = 0;
    let falhas = 0;
    let lidos = 0;
    for (const [i, arquivo] of arquivos.entries()) {
      const qual = arquivos.length > 1 ? `print ${i + 1} de ${arquivos.length}` : 'o print';
      situacao.textContent = `Lendo ${qual}…`;
      try {
        const r = await lerPrint(arquivo, (p) => {
          situacao.textContent = p === null ? 'Preparando o leitor (na primeira vez baixa cerca de 5 MB)…' : `Lendo ${qual}… ${Math.round(p * 100)}%`;
        });
        if (!r.texto) {
          falhas++;
          continue;
        }
        const junto = juntarPrints(campo.value, r.texto);
        campo.value = junto.texto;
        repetidas += junto.repetidas;
        duvidas.push(...r.duvidas);
        lidos++;
        const img = Object.assign(new Image(), { src: URL.createObjectURL(arquivo), alt: `Print ${i + 1}` });
        img.onload = () => URL.revokeObjectURL(img.src);
        conferir.querySelector('div').append(img);
        conferir.hidden = false;
      } catch (err) {
        console.error('Leitura do print', err);
        falhas++;
      }
    }
    if (lidos) campo.dispatchEvent(new Event('input', { bubbles: true }));
    situacao.textContent = [
      lidos && 'Pronto. Confira os acordes e a letra antes de salvar.',
      duvidas.length && `Olhe com atenção: ${[...new Set(duvidas)].join(', ')}.`,
      repetidas && `Tirei ${repetidas} linhas que se repetiam entre um print e outro.`,
      falhas && (navigator.onLine ? `Não consegui ler ${falhas === 1 ? 'um print' : falhas + ' prints'}. Tente uma imagem mais nítida, só com a cifra.` : 'Você está offline e o leitor ainda não foi baixado neste aparelho. Tente de novo com internet.'),
    ].filter(Boolean).join(' ');
    entrada.value = '';
    entrada.disabled = false;
    bloco.classList.remove('lendo');
    lendo = false;
  }

  entrada.addEventListener('change', () => ler([...entrada.files]));
  campo.addEventListener('paste', (e) => {
    const imagens = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
    if (!imagens.length) return;
    e.preventDefault();
    ler(imagens);
  });
}

// Lê o que está copiado, com o HTML quando o navegador deixa (ajuda a separar a cifra do resto da página).
async function lerCopiado() {
  try {
    const [item] = await navigator.clipboard.read();
    const pegar = async (tipo) => (item.types.includes(tipo) ? (await item.getType(tipo)).text() : '');
    return { texto: await pegar('text/plain'), html: await pegar('text/html') };
  } catch {
    try {
      return { texto: await navigator.clipboard.readText(), html: '' };
    } catch {
      return { texto: '', html: '' }; // navegador não deixou ler: a pessoa cola manualmente
    }
  }
}

const htmlEscolhaMusica = () => `<label class="campo">Guardar em qual música?<select id="musica-colar">
    <option value="">Escolha a música</option><option value="nova">+ Cadastrar como música nova</option>
    ${api.musicas().sort(porTitulo).map((x) => `<option value="${esc(x.id)}">${esc(x.titulo)}${x.artista ? ' · ' + esc(x.artista) : ''}${x.cifra.trim() ? '' : ' (sem cifra)'}</option>`).join('')}
  </select></label>
  <label class="campo" id="campo-nova" hidden>Título da música nova<input id="titulo-nova" maxlength="200" autocomplete="off"></label>`;

// Janela para trazer uma cifra: do que está copiado (pode ser a página inteira) ou, com dePrint, do scanner.
// Sem id, a pessoa escolhe a música; o app sugere pelo nome que veio junto.
// `recebido` é o que o favorito "Cifra" mandou.
async function colarCifra(id, dePrint = false, recebido = null) {
  const copiado = recebido ? recebido : dePrint ? { texto: '', html: '' } : await lerCopiado();
  const m = id && api.musica(id);
  const d = abrirDialogo(`<h2>${dePrint ? 'Ler print' : 'Colar cifra'}${m ? ' · ' + esc(m.titulo) : ''}</h2>
    ${dePrint ? htmlScanner() : `<p class="item-sub">${copiado.texto ? 'Confira e toque em Salvar.' : 'Pode copiar a página inteira da cifra: o app fica só com os acordes e a letra.'}</p>`}
    <label class="campo"><span class="sr">Cifra</span>
      <textarea id="txt-colar" rows="12" maxlength="60000" spellcheck="false" placeholder="${dePrint ? 'A cifra lida aparece aqui' : 'Toque aqui, segure e escolha “Colar”'}"></textarea></label>
    <p class="item-sub" id="limpeza" role="status" hidden><span></span> <button type="button" class="btn btn-mini">Manter tudo</button></p>
    ${m ? '' : htmlEscolhaMusica()}
    <p class="item-sub" id="tom-colar"></p>
    <p class="erro-form" id="erro-colar" role="alert"></p>
    <div class="acoes"><button class="btn" data-fechar>Cancelar</button><button class="btn btn-primario" id="salvar-colar">${ic('ok')} Salvar</button></div>`, 'dialogo-colar');
  const txt = d.querySelector('#txt-colar');
  const limpeza = d.querySelector('#limpeza');
  const escolha = d.querySelector('#musica-colar');
  const tituloNova = d.querySelector('#titulo-nova');
  let escolheu = false; // depois que a pessoa escolhe, o app não troca mais
  let original = '';
  let artistaNova = '';

  const mostrarNova = () => (d.querySelector('#campo-nova').hidden = escolha.value !== 'nova');
  function sugerir(linhas, titulo = '') {
    if (!escolha || escolheu) return;
    const achada = acharMusica(titulo ? [titulo, ...linhas] : linhas, api.musicas());
    escolha.value = achada?.id || (titulo ? 'nova' : '');
    if (titulo) tituloNova.value = titulo.slice(0, 200);
    mostrarNova();
  }
  const mostrarTom = () => {
    const { cifra: c, tom } = cifra.prepararColagem(txt.value);
    const detectado = tom || primeiroAcorde(c);
    d.querySelector('#tom-colar').textContent = detectado ? `Tom da cifra: ${detectado}` : '';
  };
  function receber(copia) {
    const { texto, html = '', titulo = '', artista = '', exata = false } = abrirGuardada(copia.texto) || copia;
    const r = exata ? { cifra: texto, cabecalho: [], removidas: 0 } : cifra.extrairDaPagina(texto, html);
    original = texto;
    txt.value = r.cifra;
    txt.scrollTop = 0;
    limpeza.hidden = !r.removidas;
    limpeza.querySelector('span').textContent = `Tirei ${r.removidas} linhas da página que não eram da cifra. Confira o começo e o fim.`;
    sugerir([...r.cabecalho, artista], titulo || r.titulo);
    artistaNova = artista;
    // Evita guardar numa música a cifra que tinha ficado guardada de outra.
    d.querySelector('#erro-colar').textContent = m && titulo && !acharMusica([titulo], [m]) ? `Atenção: esta cifra é de “${titulo}”. Confira antes de salvar.` : '';
    mostrarTom();
  }

  escolha?.addEventListener('change', () => {
    escolheu = true;
    mostrarNova();
  });
  limpeza.querySelector('button').addEventListener('click', () => {
    txt.value = original;
    limpeza.hidden = true;
    mostrarTom();
  });
  txt.addEventListener('input', () => {
    mostrarTom();
    if (dePrint) sugerir(txt.value.split('\n').filter((l) => l.trim()).slice(0, 8));
  });
  if (dePrint) ligarScanner(d, txt);
  else {
    // Campo vazio: trata como cópia da página. Com texto, é a pessoa completando: cola normal.
    txt.addEventListener('paste', (e) => {
      const texto = e.clipboardData?.getData('text/plain');
      if (!texto || txt.value.trim()) return;
      e.preventDefault();
      receber({ texto, html: e.clipboardData.getData('text/html') });
    });
    if (copiado.texto) receber(copiado);
    else txt.focus();
  }

  d.querySelector('#salvar-colar').addEventListener('click', async (e) => {
    const botao = e.currentTarget;
    const erro = d.querySelector('#erro-colar');
    erro.textContent = '';
    const nova = escolha?.value === 'nova';
    const musica = nova ? { titulo: tituloNova.value.trim(), artista: artistaNova || null, temas: [], excluida: false } : api.musica(id || escolha.value);
    const { cifra: texto, tom } = cifra.prepararColagem(dePrint && musica ? tirarCabecalho(txt.value, musica) : txt.value);
    if (!texto) {
      erro.textContent = dePrint ? 'Escolha um print antes de salvar.' : 'Cole a cifra no campo antes de salvar.';
      return txt.focus();
    }
    if (texto.length > 50000) {
      erro.textContent = 'Essa cifra é grande demais (máximo de 50 mil caracteres).';
      return;
    }
    if (!musica) {
      erro.textContent = 'Escolha em qual música guardar.';
      return escolha.focus();
    }
    if (nova && !musica.titulo) {
      erro.textContent = 'Informe o título da música nova.';
      return tituloNova.focus();
    }
    if (!id && musica.cifra?.trim() && !(await confirmar(`“${musica.titulo}” já tem cifra. Trocar por esta?`, 'Trocar cifra'))) return;
    const atual = nova ? musica : api.musica(musica.id);
    const tomAntigo = atual.tom || '';
    const tomCifra = tom || primeiroAcorde(texto);
    botaoCarregando(botao, true);
    try {
      const salva = await api.salvarMusica({ ...atual, cifra: texto, tom: tomCifra || tomAntigo || null });
      // A cifra veio em outro tom: os louvores que usavam o tom antigo continuam nele.
      if (tomAntigo && tomCifra && tomCifra !== tomAntigo) {
        for (const l of api.louvores()) {
          if (!l.itens.some((it) => it.musica_id === salva.id && !it.tom)) continue;
          await api.salvarLouvor({ ...l, itens: l.itens.map((it) => (it.musica_id === salva.id && !it.tom ? { ...it, tom: tomAntigo } : it)) });
        }
        aviso(`Cifra salva no tom ${tomCifra}. Nos louvores ela continua em ${tomAntigo}.`);
      } else aviso('Cifra salva.');
      d.close();
      if (!id) location.hash = `#/m/${salva.id}`;
    } catch (err) {
      erro.textContent = err.message;
      botaoCarregando(botao, false);
    }
  });
}

// Chegada do favorito "Cifra": abre a lista e a janela com a cifra pronta para conferir.
async function vReceber(params) {
  const recebido = { ...Object.fromEntries(params), exata: params.get('exata') === '1' };
  history.replaceState(null, '', '#/'); // atualizar a página não abre a janela de novo
  vMusicas();
  await api.sincronizar().catch(() => {}); // a lista precisa estar completa para sugerir a música
  if (recebido.texto?.trim()) colarCifra(null, false, recebido);
  else aviso('Não achei cifra naquela página.', { erro: true });
}

function escolherLouvor(m, semitons) {
  const tom = cifra.transporTom(m.tom, semitons);
  const lista = api
    .louvores()
    .filter((l) => !l.data || l.data >= hoje())
    .sort((a, b) => (a.data || '9999').localeCompare(b.data || '9999') || a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }));
  const d = abrirDialogo(`<h2>Pôr “${esc(m.titulo)}” num louvor</h2>
    ${tom ? `<p class="item-sub">Vai no tom ${esc(tom)}.</p>` : ''}
    <ul class="lista lista-dialogo">${
      lista.length
        ? lista
            .map((l) => {
              const tem = l.itens.some((it) => it.musica_id === m.id);
              return `<li><button class="item" data-id="${l.id}" ${tem ? 'disabled' : ''}><span class="item-txt"><span class="item-tit">${esc(l.nome)}</span>
              <span class="item-sub">${[tem && 'Já está neste', l.tipo === 'missao' && 'Missão', l.data && formatarData(l.data), l.local].filter(Boolean).map(esc).join(' · ')}</span></span>${ic(tem ? 'ok' : 'mais')}</button></li>`;
            })
            .join('')
        : '<li class="vazio">Nenhum louvor ou missão por vir.</li>'
    }</ul>
    <div class="acoes"><a class="btn" href="#/l/novo?musica=${m.id}&tom=${encodeURIComponent(semitons ? tom : '')}" data-fechar>${ic('mais')} Criar novo</a>
    <button class="btn" data-fechar>Fechar</button></div>`);
  d.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-id]');
    if (!b) return;
    const l = api.louvor(b.dataset.id);
    if (l.itens.some((it) => it.musica_id === m.id)) return aviso('Essa música já está nesse louvor.');
    botaoCarregando(b, true);
    try {
      await api.salvarLouvor({ ...l, itens: [...l.itens, { musica_id: m.id, tom: semitons ? tom : '' }] });
      d.close();
      aviso(`Adicionada em “${l.nome}”.`, { acao: { rotulo: 'Abrir', fn: () => (location.hash = `#/l/${l.id}`) } });
    } catch (err) {
      aviso(err.message, { erro: true });
      botaoCarregando(b, false);
    }
  });
}

function vEditorMusica(params, id) {
  let m = id ? api.musica(id) : null;
  if (id && !m) return naoEncontrado('Música não encontrada.');
  const v = m || { titulo: '', artista: '', tom: '', bpm: null, temas: [], cifra: '', link: '' };
  const todosTemas = [...new Set(api.musicas().flatMap((x) => x.temas || []))].sort();

  main.innerHTML = `<section class="pagina">
    <a class="voltar" href="${m ? '#/m/' + m.id : '#/'}">${ic('voltar')} Cancelar</a>
    <h1>${m ? 'Editar música' : 'Nova música'}</h1>
    <form class="form painel vidro" id="form" novalidate>
      <div class="grade">
        <label class="campo largo">Título *<input name="titulo" required maxlength="200" value="${esc(v.titulo)}" autocomplete="off"></label>
        <label class="campo">Artista / versão<input name="artista" maxlength="200" value="${esc(v.artista || '')}" autocomplete="off"></label>
        <label class="campo">Tom <small>(trocar transpõe a cifra)</small><select name="tom">${opcoesTom(v.tom, { vazio: 'Detectar pela cifra' })}</select></label>
        <label class="campo">BPM<input name="bpm" type="number" inputmode="numeric" min="20" max="300" value="${v.bpm || ''}"></label>
        <label class="campo">Temas <small>(separe por vírgula)</small><input name="temas" maxlength="400" list="temas-sugeridos" value="${esc((v.temas || []).join(', '))}" placeholder="adoração, ceia, missões"></label>
        <datalist id="temas-sugeridos">${todosTemas.map((t) => `<option value="${esc(t)}">`).join('')}</datalist>
        <label class="campo largo">Link de referência <small>(YouTube, Spotify…)</small><input name="link" type="url" maxlength="500" value="${esc(v.link || '')}" placeholder="https://"></label>
      </div>
      ${htmlScanner()}
      <div class="editor-cifra">
        <label class="campo">Cifra e letra
          <textarea name="cifra" rows="18" maxlength="50000" spellcheck="false" placeholder="[Intro] G D Em C&#10;&#10;G            D&#10;Primeira linha da letra">${esc(v.cifra || '')}</textarea>
        </label>
        <div class="previa" aria-label="Pré-visualização"><p class="rotulo-previa">Pré-visualização</p><div class="cifra" id="previa"></div></div>
      </div>
      <details class="ajuda"><summary>Como colar a cifra</summary>
        <p>Cole do jeito que está no site de cifras: acordes numa linha e a letra na linha de baixo. O app reconhece sozinho as linhas de acordes para transpor e para o modo só letra.</p>
        <p>Para nomear partes, use <code>[Refrão]</code>, <code>[Verso 2]</code> ou <code>Intro: G D Em C</code>. Também aceita acorde no meio da letra: <code>[G]Santo é o Senhor</code>.</p>
      </details>
      <p class="erro-form" id="erro" role="alert"></p>
      <div class="acoes">
        ${m ? `<button type="button" class="btn btn-perigo" id="excluir">${ic('lixo')} Mandar para a lixeira</button>` : ''}
        <span class="espaco"></span>
        <a class="btn" href="${m ? '#/m/' + m.id : '#/'}">Cancelar</a>
        <button class="btn btn-primario" type="submit">${ic('ok')} Salvar</button>
      </div>
    </form>
  </section>`;

  const form = main.querySelector('#form');
  const previa = main.querySelector('#previa');
  let tempo;
  const atualizarPrevia = () => {
    previa.innerHTML = cifra.renderizarCifra(form.cifra.value, 'cifra') || '<p class="vazio">A cifra aparece aqui.</p>';
  };
  form.cifra.addEventListener('input', () => {
    clearTimeout(tempo);
    tempo = setTimeout(atualizarPrevia, 200);
  });
  atualizarPrevia();
  ligarScanner(main, form.cifra);

  // Trocar o tom com cifra preenchida reescreve os acordes no tom novo.
  let tomAnterior = form.tom.value;
  form.tom.addEventListener('change', () => {
    const novo = form.tom.value;
    const texto = form.cifra.value;
    if (tomAnterior && novo && texto.trim()) {
      const n = cifra.semitonsEntre(tomAnterior, novo);
      if (n) {
        form.cifra.value = cifra.transporTexto(texto, n, cifra.usarBemol(tomAnterior, n, texto));
        atualizarPrevia();
        aviso(`Cifra transposta de ${tomAnterior} para ${novo}. Toque em Salvar para guardar.`);
      }
    }
    tomAnterior = novo;
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const erro = main.querySelector('#erro');
    erro.textContent = '';
    const titulo = form.titulo.value.trim();
    if (!titulo) {
      erro.textContent = 'Informe o título.';
      return form.titulo.focus();
    }
    const bpm = form.bpm.value ? Number(form.bpm.value) : null;
    if (bpm !== null && (!Number.isInteger(bpm) || bpm < 20 || bpm > 300)) {
      erro.textContent = 'BPM deve ser um número entre 20 e 300.';
      return form.bpm.focus();
    }
    const link = form.link.value.trim();
    if (link && !/^https?:\/\/\S+$/i.test(link)) {
      erro.textContent = 'O link precisa começar com http:// ou https://';
      return form.link.focus();
    }
    const temas = [...new Set(form.temas.value.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 20);
    const colada = cifra.prepararColagem(form.cifra.value);
    const dados = {
      ...(m || {}),
      titulo,
      artista: form.artista.value.trim() || null,
      tom: form.tom.value || colada.tom || primeiroAcorde(colada.cifra) || null,
      bpm,
      temas,
      link: link || null,
      cifra: colada.cifra,
    };
    const botao = form.querySelector('[type=submit]');
    botaoCarregando(botao, true);
    try {
      const salvo = await api.salvarMusica(dados);
      aviso('Música salva.');
      location.hash = `#/m/${salvo.id}`;
    } catch (err) {
      erro.textContent = conflitoNoEditor(err, () => (m = api.musica(id)));
      botaoCarregando(botao, false);
    }
  });

  main.querySelector('#excluir')?.addEventListener('click', async () => {
    if (!(await confirmar(`Mandar “${m.titulo}” para a lixeira? Dá para restaurar depois em Ajustes.`, 'Mandar para a lixeira'))) return;
    try {
      await api.excluirMusica(api.musica(m.id));
      aviso('Música na lixeira.');
      location.hash = '#/';
    } catch (err) {
      aviso(err.message, { erro: true });
    }
  });
}

// ---------- Louvores e Missões ----------
// Selo só para "Missão" (a exceção); o filtro é por local.
const seloMissao = (l) => (l.tipo === 'missao' ? '<span class="selo selo-missao">Missão</span>' : '');
const locaisUsados = () => [...new Set(api.louvores().map((l) => (l.local || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));

function vLouvores() {
  main.innerHTML = `<section class="pagina">
    <div class="cab-pagina">
      <div><p class="sobretitulo">${esc(NOME_MINISTERIO)}</p><h1>Louvores e Missões</h1></div>
      <div class="acoes-lista"><a class="btn" href="#/l/lista">${ic('colar')} Criar de uma lista</a>
        <a class="btn btn-primario" href="#/l/novo">${ic('mais')} Novo</a></div>
    </div>
    <div class="filtro-local" id="filtro-local" role="group" aria-label="Filtrar por local"></div>
    <div id="grupos"></div>
  </section>`;

  function atualizar() {
    const locais = locaisUsados();
    if (filtroLocal && !locais.includes(filtroLocal)) filtroLocal = '';
    main.querySelector('#filtro-local').innerHTML = locais.length
      ? [['', 'Todos os locais'], ...locais.map((x) => [x, x])]
          .map(([v, r]) => `<button class="chip-filtro" data-local="${esc(v)}" aria-pressed="${v === filtroLocal}">${esc(r)}</button>`)
          .join('')
      : '';
    const todos = api.louvores().filter((l) => !filtroLocal || (l.local || '').trim() === filtroLocal);
    const porNome = (a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true, sensitivity: 'base' });
    const proximos = todos.filter((l) => !l.data || l.data >= hoje()).sort((a, b) => (a.data || '9999').localeCompare(b.data || '9999') || porNome(a, b));
    const anteriores = todos.filter((l) => l.data && l.data < hoje()).sort((a, b) => b.data.localeCompare(a.data) || porNome(a, b));
    const cartao = (l) => `<li><a class="item" href="#/l/${l.id}">
      ${seloMissao(l)}
      <span class="item-txt"><span class="item-tit">${esc(l.nome)}</span>
      <span class="item-sub">${[l.data && formatarData(l.data), l.local, `${l.itens.length} música${l.itens.length === 1 ? '' : 's'}`].filter(Boolean).map(esc).join(' · ')}</span></span>
      ${ic('seta')}</a></li>`;
    const grupo = (titulo, lista) => (lista.length ? `<h2 class="titulo-grupo">${titulo}</h2><ul class="lista painel vidro">${lista.map(cartao).join('')}</ul>` : '');
    main.querySelector('#grupos').innerHTML =
      grupo('Próximos', proximos) + grupo('Anteriores', anteriores) ||
      `<div class="painel vidro vazio"><p>Nenhum louvor ou missão ainda. Crie um para montar a sequência de músicas.</p></div>`;
  }

  main.querySelector('#filtro-local').addEventListener('click', (e) => {
    const b = e.target.closest('[data-local]');
    if (!b) return;
    filtroLocal = b.dataset.local;
    atualizar();
  });
  aoMudarDados = atualizar;
  atualizar();
}

function vLouvor(params, id) {
  const l = api.louvor(id);
  if (!l || l.excluido) return naoEncontrado('Louvor não encontrado (pode ter ido para a lixeira).');

  const linhas = l.itens
    .map((it, i) => {
      const m = api.musica(it.musica_id);
      const controles = `
        <button class="btn-ic" data-acao="subir" data-i="${i}" aria-label="Subir" ${i === 0 ? 'disabled' : ''}>${ic('cima')}</button>
        <button class="btn-ic" data-acao="descer" data-i="${i}" aria-label="Descer" ${i === l.itens.length - 1 ? 'disabled' : ''}>${ic('baixo')}</button>
        <button class="btn-ic" data-acao="remover" data-i="${i}" aria-label="Tirar do louvor">${ic('fechar')}</button>`;
      if (!m || m.excluida) return `<li class="item-louvor removida"><span class="num">${i + 1}</span><span class="item-txt"><span class="item-tit">Música removida</span></span><span class="controles">${controles}</span></li>`;
      const t = it.tom ? cifra.semitonsEntre(m.tom, it.tom) : 0;
      return `<li class="item-louvor">
        <span class="num">${i + 1}</span>
        <a class="item-txt" href="#/m/${m.id}?${new URLSearchParams({ ...(t ? { t } : {}), de: l.id })}"><span class="item-tit">${esc(m.titulo)}</span><span class="item-sub">${esc(m.artista || '')}</span></a>
        <label class="tom-item"><span class="sr">Tom de “${esc(m.titulo)}”</span>
          <select data-acao="tom" data-i="${i}" ${m.tom ? '' : 'disabled title="Cadastre o tom original da música para poder transpor"'}>${opcoesTom(it.tom, { base: m.tom, vazio: `Original${m.tom ? ' (' + m.tom + ')' : ''}` })}</select></label>
        <span class="controles">${controles}</span>
      </li>`;
    })
    .join('');

  main.innerHTML = `<section class="pagina">
    <a class="voltar" href="#/l">${ic('voltar')} Louvores e Missões</a>
    <header class="cab-musica">
      ${seloMissao(l)}
      <h1>${esc(l.nome)}</h1>
      <p class="item-sub">${[l.data && formatarData(l.data), l.local].filter(Boolean).map(esc).join(' · ')}</p>
      ${l.observacoes ? `<p class="obs">${esc(l.observacoes)}</p>` : ''}
    </header>
    <div class="barra vidro">
      <a class="btn btn-primario ${l.itens.length ? '' : 'desativado'}" href="#/palco/l/${l.id}" ${l.itens.length ? '' : 'aria-disabled="true" tabindex="-1"'}>${ic('palco')} Abrir no palco</a>
      <button class="btn" id="adicionar">${ic('mais')} Adicionar música</button>
      <a class="btn" href="#/l/lista?em=${l.id}">${ic('colar')} Colar lista</a>
      <span class="espaco"></span>
      <button class="btn-ic" id="baixar" aria-label="Baixar o louvor em texto" title="Baixar (.txt)">${ic('baixar')}</button>
      <a class="btn-ic" href="#/l/${l.id}/editar" aria-label="Editar dados do louvor" title="Editar">${ic('editar')}</a>
    </div>
    <ol class="lista painel vidro lista-louvor" id="itens">${linhas || '<li class="vazio">Nenhuma música ainda. Use “Adicionar música” ou “Colar lista”.</li>'}</ol>
  </section>`;

  async function salvarItens(novos, focoSeletor, ...alternativas) {
    const atual = api.louvor(id);
    try {
      await api.salvarLouvor({ ...atual, itens: novos });
    } catch (err) {
      aviso(err.message, { erro: true });
    }
    // Devolve o foco ao controle equivalente (ou ao vizinho, se ele ficou desativado).
    const alvo = [focoSeletor, ...alternativas].map((sel) => sel && main.querySelector(sel)).find((el) => el && !el.disabled);
    alvo?.focus();
  }

  const lista = main.querySelector('#itens');
  lista.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-acao]');
    if (!b) return;
    const i = Number(b.dataset.i);
    const itens = [...api.louvor(id).itens];
    if (b.dataset.acao === 'remover') {
      itens.splice(i, 1);
      return salvarItens(itens, `[data-acao="remover"][data-i="${Math.min(i, itens.length - 1)}"]`, '#adicionar');
    }
    const j = b.dataset.acao === 'subir' ? i - 1 : i + 1;
    [itens[i], itens[j]] = [itens[j], itens[i]];
    salvarItens(itens, `[data-acao="${b.dataset.acao}"][data-i="${j}"]`, `[data-acao="${b.dataset.acao === 'subir' ? 'descer' : 'subir'}"][data-i="${j}"]`);
  });
  lista.addEventListener('change', (e) => {
    const s = e.target.closest('select[data-acao="tom"]');
    if (!s) return;
    const i = Number(s.dataset.i);
    const itens = api.louvor(id).itens.map((it, k) => (k === i ? { ...it, tom: s.value } : it));
    salvarItens(itens, `select[data-i="${i}"]`);
  });

  main.querySelector('#adicionar').addEventListener('click', () => adicionarMusicas(id));
  main.querySelector('#baixar').addEventListener('click', () => {
    const atual = api.louvor(id);
    const partes = atual.itens
      .map((it, i) => {
        const m = api.musica(it.musica_id);
        if (!m || m.excluida) return null;
        return `${i + 1}. ` + textoMusica(m, it.tom ? cifra.semitonsEntre(m.tom, it.tom) : 0, pref.ler('modo', 'cifra'));
      })
      .filter(Boolean);
    const cab = `${atual.nome} — ${TIPOS[atual.tipo]}${atual.data ? ' — ' + formatarData(atual.data) : ''}\n${'='.repeat(40)}\n\n`;
    baixarArquivo(`${nomeArquivo(atual.nome)}${atual.data ? '-' + atual.data : ''}.txt`, cab + partes.join('\n' + '-'.repeat(40) + '\n\n'));
  });

  aoMudarDados = () => {
    const novo = api.louvor(id);
    if (!novo || novo.atualizado_em !== l.atualizado_em) rotear(true);
  };
}

function adicionarMusicas(louvorId) {
  const d = abrirDialogo(`<h2>Adicionar música</h2>
    <label class="busca">${ic('busca')}<span class="sr">Buscar</span><input type="search" id="qd" placeholder="Buscar música" autocomplete="off"></label>
    <ul class="lista lista-dialogo" id="res"></ul>
    <div class="acoes"><button class="btn btn-primario" data-fechar>Concluir</button></div>`);
  const q = d.querySelector('#qd');
  const res = d.querySelector('#res');
  function listar() {
    const ja = new Set(api.louvor(louvorId).itens.map((it) => it.musica_id));
    const termo = semAcento(q.value.trim());
    const achadas = api
      .musicas()
      .filter((m) => !termo || semAcento(m.titulo + ' ' + (m.artista || '') + ' ' + (m.temas || []).join(' ')).includes(termo))
      .sort(porTitulo)
      .slice(0, 80);
    res.innerHTML =
      achadas
        .map((m) => {
          const tem = ja.has(m.id);
          return `<li><button class="item" data-id="${m.id}" ${tem ? 'disabled' : ''}><span class="item-txt"><span class="item-tit">${esc(m.titulo)}</span>
            <span class="item-sub">${esc(m.artista || '')}</span></span>${m.tom ? `<span class="pill-tom">${esc(m.tom)}</span>` : ''}${ic(tem ? 'ok' : 'mais')}</button></li>`;
        })
        .join('') || '<li class="vazio">Nenhuma música encontrada.</li>';
  }
  q.addEventListener('input', listar);
  res.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-id]');
    if (!b) return;
    botaoCarregando(b, true);
    const l = api.louvor(louvorId);
    try {
      await api.salvarLouvor({ ...l, itens: [...l.itens, { musica_id: b.dataset.id, tom: '' }] });
      listar();
    } catch (err) {
      aviso(err.message, { erro: true });
      botaoCarregando(b, false);
    }
  });
  listar();
  q.focus();
}

// Dados do louvor/missão: usados no editor e na criação a partir de uma lista.
const htmlCamposLouvor = (v) => `<fieldset class="campo largo tipo-escolha"><legend>Tipo</legend>
        <label><input type="radio" name="tipo" value="louvor" ${v.tipo === 'louvor' ? 'checked' : ''}> Louvor</label>
        <label><input type="radio" name="tipo" value="missao" ${v.tipo === 'missao' ? 'checked' : ''}> Missão</label>
      </fieldset>
      <div class="grade">
        <label class="campo largo">Nome *<input name="nome" required maxlength="200" value="${esc(v.nome)}" placeholder="Ex.: Louvor de domingo, Missão no bairro" autocomplete="off"></label>
        <label class="campo">Data<input name="data" type="date" value="${esc(v.data || '')}"></label>
        <label class="campo">Local<input name="local" maxlength="200" value="${esc(v.local || '')}" autocomplete="off" list="locais-usados" placeholder="Ex.: Matriz, Capela São José"></label>
        <datalist id="locais-usados">${locaisUsados().map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
        <label class="campo largo">Observações<textarea name="observacoes" rows="3" maxlength="5000">${esc(v.observacoes || '')}</textarea></label>
      </div>`;

const lerCamposLouvor = (form) => ({
  nome: form.nome.value.trim(),
  tipo: form.tipo.value,
  data: form.data.value || null,
  local: form.local.value.trim() || null,
  observacoes: form.observacoes.value.trim() || null,
});

function vEditorLouvor(params, id) {
  let l = id ? api.louvor(id) : null;
  if (id && !l) return naoEncontrado('Louvor não encontrado.');
  let base = l;
  const v = l || { nome: '', tipo: 'louvor', data: '', local: '', observacoes: '' };

  main.innerHTML = `<section class="pagina">
    <a class="voltar" href="${l ? '#/l/' + l.id : '#/l'}">${ic('voltar')} Cancelar</a>
    <h1>${l ? 'Editar' : 'Novo louvor ou missão'}</h1>
    <form class="form painel vidro" id="form" novalidate>
      ${htmlCamposLouvor(v)}
      <p class="erro-form" id="erro" role="alert"></p>
      <div class="acoes">
        ${l ? `<button type="button" class="btn btn-perigo" id="excluir">${ic('lixo')} Mandar para a lixeira</button>` : ''}
        <span class="espaco"></span>
        <a class="btn" href="${l ? '#/l/' + l.id : '#/l'}">Cancelar</a>
        <button class="btn btn-primario" type="submit">${ic('ok')} Salvar</button>
      </div>
    </form>
  </section>`;

  const form = main.querySelector('#form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const erro = main.querySelector('#erro');
    const nome = form.nome.value.trim();
    if (!nome) {
      erro.textContent = 'Informe o nome.';
      return form.nome.focus();
    }
    const musicaInicial = params.get('musica');
    const itens = l ? api.louvor(l.id).itens : musicaInicial && api.musica(musicaInicial) ? [{ musica_id: musicaInicial, tom: params.get('tom') || '' }] : [];
    const botao = form.querySelector('[type=submit]');
    botaoCarregando(botao, true);
    try {
      const salvo = await api.salvarLouvor({
        ...(base || {}),
        ...lerCamposLouvor(form),
        itens,
      });
      aviso('Salvo.');
      location.hash = `#/l/${salvo.id}`;
    } catch (err) {
      erro.textContent = conflitoNoEditor(err, () => (base = api.louvor(id)));
      botaoCarregando(botao, false);
    }
  });

  main.querySelector('#excluir')?.addEventListener('click', async () => {
    if (!(await confirmar(`Mandar “${l.nome}” para a lixeira? Dá para restaurar depois em Ajustes.`, 'Mandar para a lixeira'))) return;
    try {
      await api.excluirLouvor(api.louvor(l.id));
      aviso('Enviado para a lixeira.');
      location.hash = '#/l';
    } catch (err) {
      aviso(err.message, { erro: true });
    }
  });
}

// Cola uma lista de nomes, confere o que o app reconheceu e cria o louvor/missão.
// Com ?em=<id>, põe as músicas no fim de um louvor que já existe.
function vListaColada(params) {
  const destinoId = params.get('em');
  const destino = destinoId && api.louvor(destinoId);
  if (destinoId && (!destino || destino.excluido)) return naoEncontrado('Louvor não encontrado.');
  const voltar = destino ? `#/l/${destino.id}` : '#/l';

  main.innerHTML = `<section class="pagina">
    <a class="voltar" href="${voltar}">${ic('voltar')} Cancelar</a>
    <h1>${destino ? 'Colar lista' : 'Criar de uma lista'}</h1>
    <form class="form painel vidro" id="form" novalidate>
      <label class="campo">Lista de músicas <small>(uma por linha; pode ter número, artista e tom)</small>
        <textarea name="lista" rows="8" maxlength="20000" spellcheck="false" placeholder="1. Nome da música - G&#10;2. Outra música (Am)&#10;3. Mais uma"></textarea></label>
      <div id="conferir" hidden>
        <p class="resumo-lista" role="status"></p>
        <ol class="lista lista-conferir"></ol>
      </div>
      ${destino ? `<p class="nota">As músicas entram no fim de “${esc(destino.nome)}”.</p>` : htmlCamposLouvor({ nome: '', tipo: 'louvor' })}
      <p class="erro-form" id="erro" role="alert"></p>
      <div class="acoes"><a class="btn" href="${voltar}">Cancelar</a>
        <button class="btn btn-primario" type="submit">${ic('ok')} ${destino ? 'Adicionar ao louvor' : 'Criar'}</button></div>
    </form>
  </section>`;

  const form = main.querySelector('#form');
  const conferir = main.querySelector('#conferir');
  const jaNoLouvor = new Set((destino?.itens || []).map((it) => it.musica_id));
  const escolhas = new Map(); // o que a pessoa mudou, para não perder ao editar a lista
  let itens = [];
  let tempo;

  const opcaoMusica = (m, sel, usadas) => {
    const ocupada = m.id !== sel && usadas.has(m.id);
    return `<option value="${esc(m.id)}" ${m.id === sel ? 'selected' : ''} ${ocupada ? 'disabled' : ''}>${esc(m.titulo)}${m.artista ? ' · ' + esc(m.artista) : ''}${ocupada ? ' (já está)' : ''}</option>`;
  };

  // Tom pedido na lista, na mesma família (maior/menor) da música; vazio = tom original.
  function tomDoItem(it) {
    const base = api.musica(it.escolha)?.tom;
    if (!base || !it.tom) return '';
    const tom = it.tom.replace(/m$/, '') + (ehMenor(base) ? 'm' : '');
    return cifra.semitonsEntre(base, tom) ? tom : '';
  }

  function selos(it) {
    if (it.escolha === 'nova') return '<span class="pill-sem">nova</span>';
    if (!it.escolha) return `<span class="pill-sem">${it.repetida ? (jaNoLouvor.has(it.musicaId) ? 'já está no louvor' : 'repetida') : it.certeza === 'nao' ? 'não achei' : 'fora'}</span>`;
    return it.certeza === 'duvida' && !it.mexeu ? '<span class="selo">confira</span>' : '';
  }

  function analisar() {
    const musicas = api.musicas().sort(porTitulo);
    const usadas = new Set(jaNoLouvor);
    const vezes = new Map(); // a mesma linha pode aparecer mais de uma vez
    itens = lerLista(form.lista.value, musicas).map((it) => {
      vezes.set(it.linha, (vezes.get(it.linha) || 0) + 1);
      const chave = `${vezes.get(it.linha)}:${it.linha}`;
      const salva = escolhas.get(chave);
      const item = { ...it, chave, escolha: it.musicaId, ...salva };
      // A mesma música nunca entra duas vezes no louvor: vale a primeira linha.
      const marca = item.escolha === 'nova' ? 'nova:' + semAcento(it.nome) : item.escolha;
      item.repetida = !!marca && usadas.has(marca);
      if (item.repetida) item.escolha = '';
      else if (marca) usadas.add(marca);
      return item;
    });
    conferir.hidden = !itens.length;
    conferir.querySelector('ol').innerHTML = itens
      .map((it, i) => {
        const m = api.musica(it.escolha);
        const parecidas = it.parecidas.map(api.musica);
        return `<li class="item-louvor"><span class="num">${i + 1}</span>
          <span class="item-txt"><span class="item-sub">Na lista: ${esc(it.linha)} ${selos(it)}</span>
            <select data-campo="escolha" data-i="${i}" aria-label="Música para “${esc(it.linha)}”">
              <option value="">Deixar de fora</option>
              <option value="nova" ${it.escolha === 'nova' ? 'selected' : ''}>+ Cadastrar “${esc(it.nome)}” como nova</option>
              ${parecidas.length ? `<optgroup label="Parecidas">${parecidas.map((x) => opcaoMusica(x, it.escolha, usadas)).join('')}</optgroup>` : ''}
              <optgroup label="Todas">${musicas.filter((x) => !it.parecidas.includes(x.id)).map((x) => opcaoMusica(x, it.escolha, usadas)).join('')}</optgroup>
            </select></span>
          ${m?.tom ? `<label class="tom-item"><span class="sr">Tom de “${esc(it.linha)}”</span>
            <select data-campo="tom" data-i="${i}">${opcoesTom(tomDoItem(it), { base: m.tom, vazio: `Original (${m.tom})` })}</select></label>` : ''}</li>`;
      })
      .join('');
    const n = (f) => itens.filter(f).length;
    const entram = n((it) => it.escolha);
    conferir.querySelector('.resumo-lista').textContent = [
      `${entram} de ${itens.length} ${itens.length === 1 ? 'música entra' : 'músicas entram'}.`,
      n((it) => it.certeza === 'duvida' && it.escolha && !it.mexeu) && `${n((it) => it.certeza === 'duvida' && it.escolha && !it.mexeu)} para conferir.`,
      n((it) => it.certeza === 'nao' && !it.escolha) && `${n((it) => it.certeza === 'nao' && !it.escolha)} não achei no repertório.`,
      n((it) => it.repetida && !it.escolha) && `${n((it) => it.repetida && !it.escolha)} ${n((it) => it.repetida && !it.escolha) === 1 ? 'repetida' : 'repetidas'}.`,
    ].filter(Boolean).join(' ');
  }

  form.lista.addEventListener('input', () => {
    clearTimeout(tempo);
    tempo = setTimeout(analisar, 250);
  });
  conferir.addEventListener('change', (e) => {
    const s = e.target.closest('select[data-campo]');
    if (!s) return;
    const it = itens[s.dataset.i];
    escolhas.set(it.chave, { mexeu: true, escolha: it.escolha, tom: it.tom, ...{ [s.dataset.campo]: s.value } });
    analisar();
    conferir.querySelector(`select[data-campo="${s.dataset.campo}"][data-i="${s.dataset.i}"]`)?.focus();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearTimeout(tempo);
    analisar();
    const erro = main.querySelector('#erro');
    erro.textContent = '';
    const entram = itens.filter((it) => it.escolha);
    if (!entram.length) {
      erro.textContent = itens.length ? 'Escolha pelo menos uma música para entrar.' : 'Cole a lista de músicas.';
      return form.lista.focus();
    }
    if (jaNoLouvor.size + entram.length > 60) {
      erro.textContent = 'Um louvor pode ter até 60 músicas.';
      return;
    }
    if (!destino && !form.nome.value.trim()) {
      erro.textContent = 'Informe o nome do louvor ou missão.';
      return form.nome.focus();
    }
    const botao = form.querySelector('[type=submit]');
    botaoCarregando(botao, true);
    try {
      for (const it of entram) {
        if (it.escolha !== 'nova') continue;
        const nova = await api.salvarMusica({ titulo: it.nome, tom: it.tom || null, temas: [], cifra: '', excluida: false });
        it.escolha = nova.id;
        escolhas.set(it.chave, { mexeu: true, escolha: nova.id, tom: '' }); // se algo falhar adiante, não cadastra de novo
      }
      const novos = entram.map((it) => ({ musica_id: it.escolha, tom: tomDoItem(it) }));
      const atual = destino && api.louvor(destino.id);
      const jaTem = new Set((atual?.itens || []).map((it) => it.musica_id)); // alguém da banda pode ter adicionado agora
      const salvo = await api.salvarLouvor(atual ? { ...atual, itens: [...atual.itens, ...novos.filter((it) => !jaTem.has(it.musica_id))] } : { ...lerCamposLouvor(form), itens: novos });
      aviso(destino ? 'Músicas adicionadas.' : 'Criado com as músicas da lista.');
      location.hash = `#/l/${salvo.id}`;
    } catch (err) {
      erro.textContent = err.message;
      botaoCarregando(botao, false);
    }
  });

  // Primeira visita: o repertório pode chegar depois da lista colada.
  aoMudarDados = () => {
    if (!conferir.contains(document.activeElement) && !form.querySelector('.carregando')) analisar();
  };
  form.lista.focus();
}

// ---------- Modo palco (teleprompter) ----------
// O texto sobe sozinho passando pela linha-guia amarela. Toque no texto: mostra os controles
// (se escondidos) ou pausa/continua. Arraste para ajustar a posição.
function vPalco(params, { musicaId, louvorId }) {
  let fila;
  let saida;
  let nomeFila = '';
  if (musicaId) {
    const m = api.musica(musicaId);
    fila = m && !m.excluida ? [{ m, semitons: Number(params.get('t')) || 0 }] : [];
    saida = `#/m/${musicaId}`;
  } else {
    const l = api.louvor(louvorId);
    nomeFila = l?.nome || '';
    fila = (l?.itens || [])
      .map((it) => ({ m: api.musica(it.musica_id), tom: it.tom }))
      .filter((x) => x.m && !x.m.excluida)
      .map((x) => ({ m: x.m, semitons: x.tom ? cifra.semitonsEntre(x.m.tom, x.tom) : 0 }));
    saida = `#/l/${louvorId}`;
  }
  if (!fila.length) return naoEncontrado('Nada para mostrar no palco.');

  let indice = Math.min(Number(params.get('i')) || 0, fila.length - 1);
  let modo = pref.ler('modoPalco', 'cifra');
  let fonte = pref.ler('fontePalco2', innerWidth < 600 ? 20 : 30);
  let espelho = pref.ler('espelho', false);
  let velocidade = 5;
  let rodando = false;
  let offset = 0;
  let maximo = 0;
  let quadro = 0;
  let ultimoTempo = 0;
  let travaTela = null;
  let timerOcultar = 0;
  let timerContagem = 0;
  const VEL_MIN = 1;
  const VEL_MAX = 20;
  const pxPorSegundo = () => velocidade * 7;
  const chaveVel = () => 'vel:' + fila[indice].m.id;

  main.innerHTML = `<div class="tp" id="tp">
    <header class="tp-topo tp-ui">
      <a class="btn-ic" href="${saida}" aria-label="Sair do palco">${ic('fechar')}</a>
      <div class="palco-titulo"><strong id="p-tit"></strong><span id="p-sub"></span></div>
      ${fila.length > 1 ? `<button class="btn-ic" data-acao="ant" id="p-ant" aria-label="Música anterior">${ic('voltar')}</button><span class="palco-pos" id="p-pos"></span><button class="btn-ic" data-acao="prox" id="p-prox" aria-label="Próxima música">${ic('seta')}</button>` : ''}
      <button class="btn-ic" data-acao="tela" aria-label="Tela cheia">${ic('tela')}</button>
    </header>
    <div class="tp-area" id="tp-area" tabindex="0" aria-label="Texto do teleprompter. Toque para pausar ou continuar.">
      <div class="tp-guia" aria-hidden="true"></div>
      <div class="tp-texto" id="tp-texto"><div class="cifra cifra-palco" id="p-cifra"></div><div class="tp-fim" id="tp-fim"></div></div>
      <button class="tp-play-grande" id="tp-grande" data-acao="play" aria-label="Começar">${ic('play')}</button>
      <div class="tp-contagem" id="tp-contagem" aria-live="assertive" hidden></div>
    </div>
    <footer class="tp-controles tp-ui" role="toolbar" aria-label="Controles do palco">
      <div class="grupo"><button class="btn-ic" data-acao="inicio" aria-label="Voltar ao início">${ic('cima')}</button>
        <button class="btn-ic tp-play" data-acao="play" id="tp-play" aria-label="Começar">${ic('play')}</button></div>
      <div class="grupo" role="group" aria-label="Velocidade">
        <button class="btn-ic" data-acao="vel-" aria-label="Mais devagar">${ic('menos')}</button>
        <output class="tp-num" id="p-vel" title="Velocidade"></output>
        <button class="btn-ic" data-acao="vel+" aria-label="Mais rápido">${ic('mais')}</button></div>
      <div class="grupo" role="group" aria-label="Tamanho da letra"><button class="btn-ic" data-acao="fonte-" aria-label="Diminuir letra">A−</button><button class="btn-ic" data-acao="fonte+" aria-label="Aumentar letra">A+</button></div>
      <div class="grupo segmentado" role="group" aria-label="Exibição"><button data-modo="cifra">Cifra</button><button data-modo="letra">Letra</button></div>
      <div class="grupo" role="group" aria-label="Tom">
        <button class="btn-ic" data-acao="menos" aria-label="Descer meio tom">${ic('menos')}</button>
        <output class="tom-atual" id="p-tom"></output>
        <button class="btn-ic" data-acao="mais" aria-label="Subir meio tom">${ic('mais')}</button></div>
      <button class="btn btn-mini" data-acao="espelho" id="p-espelho" aria-pressed="false" title="Para teleprompter com vidro refletor">Espelhar</button>
    </footer>
  </div>`;

  const tp = main.querySelector('#tp');
  const area = main.querySelector('#tp-area');
  const texto = main.querySelector('#tp-texto');
  const elCifra = main.querySelector('#p-cifra');
  const elFim = main.querySelector('#tp-fim');
  const contagem = main.querySelector('#tp-contagem');

  function aplicarPosicao() {
    offset = Math.max(0, Math.min(maximo, offset));
    texto.style.transform = `translate3d(0, ${-offset}px, 0)${espelho ? ' scaleX(-1)' : ''}`;
  }

  // A primeira linha começa na linha-guia; o fim chega quando o último trecho passa por ela.
  function medir() {
    const guia = Math.round(area.clientHeight * 0.34);
    texto.style.paddingTop = guia + 'px';
    texto.style.paddingBottom = Math.round(area.clientHeight * 0.66) + 'px';
    area.style.setProperty('--guia', guia + 'px');
    maximo = elCifra.offsetHeight + elFim.offsetHeight / 2;
    aplicarPosicao();
  }

  function atualizarControles() {
    const { m, semitons } = fila[indice];
    main.querySelector('#p-tom').textContent = m.tom ? cifra.transporTom(m.tom, semitons) : semitons ? (semitons > 0 ? '+' : '') + semitons : '—';
    main.querySelector('#p-vel').textContent = velocidade;
    main.querySelector('#p-espelho').setAttribute('aria-pressed', espelho);
    main.querySelectorAll('[data-modo]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.modo === modo));
    const play = main.querySelector('#tp-play');
    play.innerHTML = ic(rodando ? 'pausa' : 'play');
    play.setAttribute('aria-label', rodando ? 'Pausar' : 'Começar');
    tp.classList.toggle('rodando', rodando);
    main.querySelector('#tp-grande').hidden = rodando || offset > 0 || !m.cifra.trim();
  }

  function desenhar(manterPosicao = false) {
    const { m, semitons } = fila[indice];
    const proporcao = maximo ? offset / maximo : 0;
    if (m.cifra.trim()) {
      const bemol = cifra.usarBemol(m.tom, semitons, m.cifra);
      elCifra.innerHTML = `<h2 class="tp-titulo-musica">${esc(m.titulo)}</h2>` + cifra.renderizarCifra(cifra.transporTexto(m.cifra, semitons, bemol), modo);
    } else {
      elCifra.innerHTML = `<div class="tp-vazio"><h2 class="tp-titulo-musica">${esc(m.titulo)}</h2><p>Esta música ainda não tem cifra.</p>
        <a class="btn btn-primario" href="#/m/${m.id}">${ic('editar')} Colar cifra</a></div>`;
    }
    elCifra.classList.toggle('modo-letra', modo === 'letra');
    elCifra.style.setProperty('--fs', fonte + 'px');
    // Modo cifra: acordes e letra não podem quebrar linha; diminui a fonte até a linha mais longa caber.
    if (modo === 'cifra' && elCifra.scrollWidth > elCifra.clientWidth) {
      const ajustada = Math.max(11, Math.floor((fonte * elCifra.clientWidth) / elCifra.scrollWidth));
      elCifra.style.setProperty('--fs', ajustada + 'px');
    }
    const prox = fila[indice + 1];
    elFim.innerHTML = prox
      ? `<p>Próxima</p><button class="btn btn-primario" data-acao="prox">${esc(prox.m.titulo)} ${ic('seta')}</button>`
      : `<p>${fila.length > 1 ? 'Fim do louvor' : 'Fim'}</p><a class="btn" href="${saida}">Sair do palco</a>`;
    main.querySelector('#p-tit').textContent = m.titulo;
    main.querySelector('#p-sub').textContent = [nomeFila, m.artista].filter(Boolean).join(' · ');
    if (fila.length > 1) {
      main.querySelector('#p-pos').textContent = `${indice + 1}/${fila.length}`;
      main.querySelector('#p-ant').disabled = indice === 0;
      main.querySelector('#p-prox').disabled = indice === fila.length - 1;
    }
    medir();
    offset = manterPosicao ? proporcao * maximo : 0;
    aplicarPosicao();
    atualizarControles();
  }

  function passo(t) {
    if (!rodando) return;
    const dt = ultimoTempo ? Math.min(0.1, (t - ultimoTempo) / 1000) : 0;
    ultimoTempo = t;
    offset += dt * pxPorSegundo();
    if (offset >= maximo) {
      offset = maximo;
      aplicarPosicao();
      return pausar();
    }
    aplicarPosicao();
    quadro = requestAnimationFrame(passo);
  }

  function mostrarUI() {
    tp.classList.remove('ui-oculta');
    clearTimeout(timerOcultar);
    if (rodando) timerOcultar = setTimeout(() => tp.classList.add('ui-oculta'), 2500);
  }

  function rodar() {
    if (!fila[indice].m.cifra.trim()) return;
    if (offset >= maximo) offset = 0;
    rodando = true;
    ultimoTempo = 0;
    quadro = requestAnimationFrame(passo);
    atualizarControles();
    mostrarUI();
  }

  function pausar() {
    rodando = false;
    cancelAnimationFrame(quadro);
    clearTimeout(timerContagem);
    contagem.hidden = true;
    atualizarControles();
    mostrarUI();
  }

  // Do início, conta 3-2-1 para dar tempo de posicionar o celular.
  function alternar() {
    if (rodando || !contagem.hidden) return pausar();
    if (offset > 0 || matchMedia('(prefers-reduced-motion: reduce)').matches) return rodar();
    let n = 3;
    contagem.hidden = false;
    contagem.textContent = n;
    main.querySelector('#tp-grande').hidden = true;
    const tic = () => {
      n -= 1;
      if (n <= 0) {
        contagem.hidden = true;
        return rodar();
      }
      contagem.textContent = n;
      timerContagem = setTimeout(tic, 800);
    };
    timerContagem = setTimeout(tic, 800);
  }

  function irPara(novo) {
    if (novo < 0 || novo >= fila.length) return;
    pausar();
    indice = novo;
    velocidade = pref.ler(chaveVel(), pref.ler('velocidade', 5));
    desenhar();
    if (louvorId) history.replaceState(null, '', `#/palco/l/${louvorId}?i=${indice}`);
  }

  // Toque, arraste e roda do mouse na área do texto.
  let toque = null;
  area.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button, a')) return;
    toque = { y: e.clientY, inicio: offset, moveu: false, id: e.pointerId };
  });
  area.addEventListener('pointermove', (e) => {
    if (!toque || toque.id !== e.pointerId) return;
    const dy = e.clientY - toque.y;
    if (!toque.moveu && Math.abs(dy) > 8) {
      toque.moveu = true;
      area.setPointerCapture(e.pointerId);
    }
    if (toque.moveu) {
      offset = toque.inicio - dy;
      aplicarPosicao();
      atualizarControles();
    }
  });
  area.addEventListener('pointerup', (e) => {
    if (!toque) return;
    const foiToque = !toque.moveu;
    toque = null;
    if (!foiToque) return;
    if (rodando && tp.classList.contains('ui-oculta')) return mostrarUI();
    alternar();
  });
  area.addEventListener('pointercancel', () => (toque = null));
  area.addEventListener('wheel', (e) => {
    e.preventDefault();
    offset += e.deltaY;
    aplicarPosicao();
    atualizarControles();
  }, { passive: false });

  tp.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    mostrarUI();
    const f = fila[indice];
    if (b.dataset.modo) {
      modo = b.dataset.modo;
      pref.gravar('modoPalco', modo);
      return desenhar(true);
    }
    switch (b.dataset.acao) {
      case 'play': return alternar();
      case 'inicio': pausar(); offset = 0; aplicarPosicao(); return atualizarControles();
      case 'vel-': velocidade = Math.max(VEL_MIN, velocidade - 1); pref.gravar(chaveVel(), velocidade); pref.gravar('velocidade', velocidade); return atualizarControles();
      case 'vel+': velocidade = Math.min(VEL_MAX, velocidade + 1); pref.gravar(chaveVel(), velocidade); pref.gravar('velocidade', velocidade); return atualizarControles();
      case 'fonte-': fonte = Math.max(14, fonte - 2); pref.gravar('fontePalco2', fonte); return desenhar(true);
      case 'fonte+': fonte = Math.min(72, fonte + 2); pref.gravar('fontePalco2', fonte); return desenhar(true);
      case 'menos': f.semitons = f.semitons <= -11 ? 0 : f.semitons - 1; return desenhar(true);
      case 'mais': f.semitons = f.semitons >= 11 ? 0 : f.semitons + 1; return desenhar(true);
      case 'espelho': espelho = !espelho; pref.gravar('espelho', espelho); aplicarPosicao(); return atualizarControles();
      case 'ant': return irPara(indice - 1);
      case 'prox': return irPara(indice + 1);
      case 'tela':
        if (document.fullscreenElement) document.exitFullscreen();
        else document.documentElement.requestFullscreen?.().catch(() => aviso('Tela cheia não disponível neste aparelho.'));
    }
  });

  // Teclado e pedal Bluetooth.
  function teclas(e) {
    if (e.target.closest('input, select, textarea')) return;
    const pagina = area.clientHeight * 0.6;
    const k = e.key;
    if (k === ' ' || k === 'Enter') { if (e.target.closest('button, a')) return; alternar(); }
    else if (k === 'ArrowRight') irPara(indice + 1);
    else if (k === 'ArrowLeft') irPara(indice - 1);
    else if (k === 'ArrowUp') { velocidade = Math.min(VEL_MAX, velocidade + 1); pref.gravar(chaveVel(), velocidade); atualizarControles(); }
    else if (k === 'ArrowDown') { velocidade = Math.max(VEL_MIN, velocidade - 1); pref.gravar(chaveVel(), velocidade); atualizarControles(); }
    else if (k === 'PageDown') { offset += pagina; aplicarPosicao(); }
    else if (k === 'PageUp') { offset -= pagina; aplicarPosicao(); }
    else if (k === 'Home') { pausar(); offset = 0; aplicarPosicao(); }
    else if (k === 'Escape' && !document.fullscreenElement) location.hash = saida;
    else return;
    e.preventDefault();
    mostrarUI();
  }
  document.addEventListener('keydown', teclas);
  const aoRedimensionar = () => medir();
  addEventListener('resize', aoRedimensionar);
  // As fontes podem terminar de carregar depois: medir de novo.
  document.fonts?.ready.then(() => main.contains(area) && medir());

  async function manterAcesa() {
    try {
      if ('wakeLock' in navigator && document.visibilityState === 'visible') travaTela = await navigator.wakeLock.request('screen');
    } catch {
      /* sem suporte ou bateria baixa */
    }
  }
  const aoVoltar = () => document.visibilityState === 'visible' && manterAcesa();
  document.addEventListener('visibilitychange', aoVoltar);
  manterAcesa();

  limpezas.push(() => {
    rodando = false;
    cancelAnimationFrame(quadro);
    clearTimeout(timerOcultar);
    clearTimeout(timerContagem);
    document.removeEventListener('keydown', teclas);
    document.removeEventListener('visibilitychange', aoVoltar);
    removeEventListener('resize', aoRedimensionar);
    travaTela?.release().catch(() => {});
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  });

  velocidade = pref.ler(chaveVel(), pref.ler('velocidade', 5));
  desenhar();
  area.focus({ preventScroll: true });
}

// ---------- Ajustes ----------
function vAjustes() {
  const d = api.obter();
  const lixoM = d.musicas.filter((m) => m.excluida).sort(porTitulo);
  const lixoL = d.louvores.filter((l) => l.excluido);
  const semCifra = api.musicas().filter((m) => !m.cifra.trim()).sort(porTitulo);
  const ehIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const aparelho = ehIOS ? 'ios' : /android/i.test(navigator.userAgent) ? 'android' : 'pc';
  const instalado = matchMedia('(display-mode: standalone)').matches || navigator.standalone;

  main.innerHTML = `<section class="pagina">
    <div class="cab-pagina"><div><p class="sobretitulo">${esc(NOME_MINISTERIO)}</p><h1>Ajustes</h1></div></div>

    <div class="painel vidro bloco">
      <h2>Sincronização</h2>
      <dl class="dados-status">
        <div><dt>Armazenamento</dt><dd>${api.modoLocal ? 'Só neste aparelho (modo local)' : 'Compartilhado com a banda'}</dd></div>
        <div><dt>Conexão</dt><dd>${navigator.onLine ? 'Online' : 'Offline — usando a cópia salva'}</dd></div>
        <div><dt>Última atualização</dt><dd>${api.modoLocal ? '—' : formatarDataHora(d.sincronizadoEm)}</dd></div>
        <div><dt>No aparelho</dt><dd>${api.musicas().length} músicas · ${api.louvores().length} louvores/missões</dd></div>
      </dl>
      ${api.modoLocal ? '<p class="nota">Para a banda toda ver e editar o mesmo repertório, preencha o arquivo <code>js/config.js</code> com os dados do Supabase.</p>' : `<button class="btn" id="sinc">${ic('sinc')} Atualizar agora</button>`}
    </div>

    <div class="painel vidro bloco">
      <h2>Sem cifra ${semCifra.length ? `<span class="pill-sem">${semCifra.length}</span>` : ''}</h2>
      ${
        semCifra.length
          ? `<p class="nota">Abra cada uma, toque em “Buscar cifra” e traga a cifra por um dos jeitos explicados abaixo.</p>
            <ul class="lista">${semCifra.map((m) => `<li><a class="item" href="#/m/${m.id}"><span class="item-txt"><span class="item-tit">${esc(m.titulo)}</span><span class="item-sub">${esc([m.artista, ...(m.temas || [])].filter(Boolean).join(' · '))}</span></span>${ic('seta')}</a></li>`).join('')}</ul>`
          : '<p class="nota">Todas as músicas já têm cifra.</p>'
      }
    </div>

    <div class="painel vidro bloco">
      <h2 id="trazer-cifra">Como trazer uma cifra</h2>
      <p>Basta uma pessoa colocar a cifra: ela aparece para a banda toda. Quem só vai tocar não precisa configurar nada.</p>
      <h3>1. Favorito “Cifra” (o mais rápido)</h3>
      <p>Lê a página da cifra aberta no navegador e traz só o tom, os acordes e a letra. Configure uma vez em cada aparelho que for buscar cifras.</p>
      <details class="ajuda"${aparelho === 'pc' ? ' open' : ''}><summary>No computador</summary>
        <p><strong>Configurar:</strong></p><ol>
        <li>Mostre a barra de favoritos: <strong>Ctrl+Shift+B</strong> no Chrome e no Edge.</li>
        <li>Arraste este botão para a barra: <a class="btn btn-mini" id="arrastar-favorito">Cifra</a></li></ol>
        <p><strong>Usar:</strong></p><ol>
        <li>Abra a página da cifra e clique em <strong>Cifra</strong> na barra de favoritos.</li>
        <li>No quadro que aparece embaixo, clique em <strong>Abrir no repertório</strong>.</li>
        <li>Confira a cifra e a música, e clique em <strong>Salvar</strong>.</li></ol></details>
      <details class="ajuda"${aparelho === 'android' ? ' open' : ''}><summary>No Android (Chrome)</summary>
        <p><strong>Configurar</strong> (abra este site pelo Chrome, não pelo app instalado):</p><ol>
        <li><button class="btn btn-mini" data-copiar-favorito>Copiar código do favorito</button></li>
        <li>No menu <strong>⋮</strong>, toque na <strong>estrela</strong> para salvar esta página nos favoritos e depois em <strong>Editar</strong>.</li>
        <li>Troque o nome por <strong>Cifra</strong>, apague o endereço (URL), cole o código e volte.</li></ol>
        <p><strong>Usar:</strong></p><ol>
        <li>Com a cifra aberta, toque na barra de endereço, digite <strong>Cifra</strong> e toque no favorito com a estrela.</li>
        <li>No quadro que aparece embaixo, toque em <strong>Guardar</strong>.</li>
        <li>Aqui no app, toque em <strong>Colar cifra</strong>: ele preenche sozinho. Confira e salve.</li></ol></details>
      <details class="ajuda"${aparelho === 'ios' ? ' open' : ''}><summary>No iPhone (Safari)</summary>
        <p><strong>Configurar</strong> (abra este site pelo Safari, não pelo app instalado):</p><ol>
        <li><button class="btn btn-mini" data-copiar-favorito>Copiar código do favorito</button></li>
        <li>Toque em <strong>Compartilhar</strong> e em <strong>Adicionar aos Favoritos</strong>, com o nome <strong>Cifra</strong>.</li>
        <li>Abra os Favoritos, toque em <strong>Editar</strong>, abra o “Cifra”, apague o endereço e cole o código.</li></ol>
        <p><strong>Usar:</strong></p><ol>
        <li>Com a cifra aberta, abra os Favoritos e toque em <strong>Cifra</strong>.</li>
        <li>No quadro que aparece embaixo, toque em <strong>Guardar</strong>.</li>
        <li>Aqui no app, toque em <strong>Colar cifra</strong> e, se o iPhone mostrar, em <strong>Colar</strong>. Confira e salve.</li></ol></details>
      <h3>2. Copiar a página</h3>
      <p>Sem configurar nada: selecione tudo na página da cifra, copie e toque em <strong>Colar cifra</strong>. O app tira o que não é cifra.</p>
      <h3>3. Ler print</h3>
      <p>Só tem a imagem? Toque em <strong>Ler print</strong> e escolha um ou mais prints, na ordem da música.</p>
    </div>

    <div class="painel vidro bloco">
      <h2>Instalar no celular</h2>
      ${
        instalado
          ? '<p>O app já está instalado neste aparelho.</p>'
          : instalador
            ? `<p>Instale para abrir como aplicativo e usar sem internet.</p><button class="btn btn-primario" id="instalar">${ic('baixar')} Instalar app</button>`
            : ehIOS
              ? '<p>No Safari, toque em <strong>Compartilhar</strong> e depois em <strong>Adicionar à Tela de Início</strong>.</p>'
              : '<p>No Chrome, abra o menu <strong>⋮</strong> e toque em <strong>Instalar app</strong> (ou “Adicionar à tela inicial”).</p>'
      }
      <p class="nota">Depois de aberto uma vez com internet, o repertório fica salvo no aparelho e abre mesmo offline.</p>
    </div>

    <div class="painel vidro bloco">
      <h2>Baixar</h2>
      <p>Uma cópia de tudo, para guardar ou imprimir.</p>
      <div class="acoes acoes-esq">
        <button class="btn" id="baixar-txt">${ic('baixar')} Repertório em texto (.txt)</button>
        <button class="btn" id="baixar-json">${ic('baixar')} Backup completo (.json)</button>
      </div>
    </div>

    <div class="painel vidro bloco">
      <h2>Lixeira</h2>
      ${
        lixoM.length || lixoL.length
          ? `<ul class="lista">${[
              ...lixoM.map((m) => `<li class="item-lixo"><span class="item-txt"><span class="item-tit">${esc(m.titulo)}</span><span class="item-sub">Música</span></span><button class="btn btn-mini" data-restaurar-m="${m.id}">Restaurar</button></li>`),
              ...lixoL.map((l) => `<li class="item-lixo"><span class="item-txt"><span class="item-tit">${esc(l.nome)}</span><span class="item-sub">${TIPOS[l.tipo]}</span></span><button class="btn btn-mini" data-restaurar-l="${l.id}">Restaurar</button></li>`),
            ].join('')}</ul>`
          : '<p class="nota">Vazia.</p>'
      }
    </div>
  </section>`;

  main.querySelector('#sinc')?.addEventListener('click', (e) => atualizarTudo(e.currentTarget));
  const favorito = main.querySelector('#arrastar-favorito');
  favorito.href = codigoFavorito();
  favorito.addEventListener('click', (e) => {
    e.preventDefault();
    aviso('Arraste para a barra de favoritos e use com a página da cifra aberta.');
  });
  main.querySelectorAll('[data-copiar-favorito]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(codigoFavorito());
        aviso('Código copiado. Siga para o próximo passo.');
      } catch {
        aviso('O navegador não deixou copiar. Tente pelo Chrome ou Safari.', { erro: true });
      }
    })
  );
  main.querySelector('#instalar')?.addEventListener('click', async () => {
    instalador.prompt();
    await instalador.userChoice;
    instalador = null;
    vAjustes();
  });
  main.querySelector('#baixar-txt').addEventListener('click', () => {
    const txt = api
      .musicas()
      .sort(porTitulo)
      .map((m) => textoMusica(m, 0, 'cifra'))
      .join('\n' + '='.repeat(40) + '\n\n');
    baixarArquivo(`repertorio-${hoje()}.txt`, txt);
  });
  main.querySelector('#baixar-json').addEventListener('click', () =>
    baixarArquivo(`repertorio-backup-${hoje()}.json`, JSON.stringify({ geradoEm: new Date().toISOString(), musicas: api.obter().musicas, louvores: api.obter().louvores }, null, 2), 'application/json')
  );
  main.querySelector('.pagina').addEventListener('click', async (e) => {
    const bm = e.target.closest('[data-restaurar-m]');
    const bl = e.target.closest('[data-restaurar-l]');
    if (!bm && !bl) return;
    try {
      if (bm) await api.excluirMusica(api.musica(bm.dataset.restaurarM), false);
      else await api.excluirLouvor(api.louvor(bl.dataset.restaurarL), false);
      aviso('Restaurado.');
    } catch (err) {
      aviso(err.message, { erro: true });
    }
  });
  aoMudarDados = () => rotear(true);
}

// ---------- Sincronização e status ----------
function mostrarStatus() {
  let texto = '';
  if (api.modoLocal) texto = 'Modo local';
  else if (!navigator.onLine) texto = 'Offline';
  statusEl.textContent = texto;
  statusEl.hidden = !texto;
}

let ultimaSinc = 0;
async function sincronizarAgora(avisar = false) {
  if (api.modoLocal) return true;
  statusEl.textContent = 'Atualizando…';
  statusEl.hidden = false;
  try {
    await api.sincronizar();
    ultimaSinc = Date.now();
    return true;
  } catch (err) {
    if (avisar || !api.obter().sincronizadoEm) aviso(err.message, { erro: true });
    return false;
  } finally {
    mostrarStatus();
  }
}

// Há versão nova do app pronta para usar? (o service worker baixa os arquivos em segundo plano)
let versaoNova = false;
async function procurarVersaoNova() {
  const registro = await navigator.serviceWorker?.getRegistration();
  if (!registro || !navigator.serviceWorker.controller || versaoNova) return versaoNova;
  await registro.update().catch(() => {}); // sem internet: quem avisa é a sincronização
  const novo = registro.installing || registro.waiting;
  if (novo) {
    await new Promise((ok) => {
      const ver = () => ['activated', 'redundant'].includes(novo.state) && ok();
      novo.addEventListener('statechange', ver);
      ver();
      setTimeout(ok, 15_000);
    });
    versaoNova ||= novo.state === 'activated';
  }
  return versaoNova;
}

// Botão de atualizar (topo e Ajustes): traz os dados da banda e a versão mais nova do app.
async function atualizarTudo(botao) {
  botaoCarregando(botao, true);
  const [dadosOk, nova] = await Promise.all([sincronizarAgora(true), procurarVersaoNova()]);
  botaoCarregando(botao, false);
  if (nova && !/\/(novo|editar|lista)\b/.test(location.hash)) {
    sessionStorage.setItem('app-atualizado', '1');
    location.reload();
  } else if (nova) aviso('Há uma versão nova do app. Salve o que está fazendo e toque em atualizar de novo.');
  else if (dadosOk) aviso('Tudo atualizado.');
}

document.getElementById('atualizar').addEventListener('click', (e) => atualizarTudo(e.currentTarget));

window.addEventListener('online', () => {
  mostrarStatus();
  sincronizarAgora();
});
window.addEventListener('offline', mostrarStatus);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && Date.now() - ultimaSinc > 60_000) sincronizarAgora();
});
window.addEventListener('dados', () => aoMudarDados?.());
window.addEventListener('hashchange', () => rotear());
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  instalador = e;
});

// ---------- Início ----------
document.title = 'Shamah · Repertório';
api.semearExemplo();
mostrarStatus();
const chegada = location.hash.slice(1); // rotear() pode trocar o endereço (ex.: #/receber)
rotear();
tutorialNaPrimeiraVez(chegada);
if (sessionStorage.getItem('app-atualizado')) {
  sessionStorage.removeItem('app-atualizado');
  aviso('App atualizado para a versão mais nova.');
}
sincronizarAgora();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('Service worker não registrado', e));
  let jaTinha = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (jaTinha) versaoNova = true;
    if (jaTinha && !document.getElementById('atualizar').disabled) aviso('Nova versão do app disponível.', { acao: { rotulo: 'Recarregar', fn: () => location.reload() } });
    jaTinha = true;
  });
}
