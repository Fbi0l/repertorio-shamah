import * as api from './api.js';
import * as cifra from './cifra.js';
import { NOME_MINISTERIO } from './config.js';
import { atualizarAbas } from './menus.js';
import { esc, semAcento, aviso, confirmar, abrirDialogo, baixarArquivo, nomeArquivo, formatarData, formatarDataHora, pref } from './util.js';

const main = document.getElementById('conteudo');
const statusEl = document.getElementById('status');
const ic = (nome) => `<svg class="ic" aria-hidden="true"><use href="#i-${nome}"/></svg>`;

let limpezas = [];
let aoMudarDados = null; // cada tela diz como se atualizar quando os dados mudam
let instalador = null; // evento beforeinstallprompt
const filtrosMusicas = { q: '', tom: '', tema: '' };
let filtroLouvores = 'todos';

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
  [/^\/l\/novo$/, (p) => vEditorLouvor(p, null)],
  [/^\/l\/([\w-]+)\/editar$/, vEditorLouvor],
  [/^\/l\/([\w-]+)$/, vLouvor],
  [/^\/palco\/m\/([\w-]+)$/, (p, id) => vPalco(p, { musicaId: id })],
  [/^\/palco\/l\/([\w-]+)$/, (p, id) => vPalco(p, { louvorId: id })],
  [/^\/ajustes$/, vAjustes],
];

function rotear(manterPosicao = false) {
  limpezas.forEach((f) => f());
  limpezas = [];
  aoMudarDados = null;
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
    <img class="hero-logo" src="img/logo-shamah.webp" alt="Ministério de Louvor Shamah — Deus presente" width="1100" height="413">
    <div class="cab-pagina">
      <div><p class="sobretitulo">${esc(NOME_MINISTERIO)}</p><h1>Músicas</h1></div>
      <a class="btn btn-primario" href="#/m/novo">${ic('mais')} Nova música</a>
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
        <a class="btn-ic" href="#/m/${m.id}/editar" aria-label="Editar música" title="Editar">${ic('editar')}</a>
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
          <p><strong>Esta música ainda não tem cifra.</strong><br>${(m.temas || []).includes('conferir versão') ? 'Confira se a versão do link é a que a banda toca, ' : 'Abra a cifra, '}copie o texto inteiro e toque em “Colar cifra”.</p>
          <div class="acoes acoes-centro">
            <a class="btn" href="${esc(linkBusca(m))}" target="_blank" rel="noopener noreferrer">${ic('busca')} ${/[?&]q=/.test(linkBusca(m)) ? 'Buscar cifra' : 'Abrir cifra'}</a>
            <button class="btn btn-primario" data-acao="colar">${ic('ok')} Colar cifra</button>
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
    if (acao === 'palco') location.hash = `#/palco/m/${m.id}?t=${semitons}`;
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

// Abre uma janela com o que está copiado no celular (quando o navegador deixa ler)
// para a pessoa conferir e salvar. Sem permissão, ela cola no campo com o dedo.
async function colarCifra(id) {
  let copiado = '';
  try {
    copiado = navigator.clipboard?.readText ? await navigator.clipboard.readText() : '';
  } catch {
    /* navegador não deixou ler: a pessoa cola manualmente */
  }
  const m = api.musica(id);
  const d = abrirDialogo(`<h2>Colar cifra · ${esc(m.titulo)}</h2>
    <p class="item-sub">${copiado ? 'Confira se é a cifra certa e toque em Salvar.' : 'Toque no campo, segure e escolha “Colar”.'}</p>
    <label class="campo"><span class="sr">Cifra</span>
      <textarea id="txt-colar" rows="12" maxlength="60000" spellcheck="false" placeholder="Cole aqui a cifra copiada">${esc(copiado)}</textarea></label>
    <p class="item-sub" id="tom-colar"></p>
    <p class="erro-form" id="erro-colar" role="alert"></p>
    <div class="acoes"><button class="btn" data-fechar>Cancelar</button><button class="btn btn-primario" id="salvar-colar">${ic('ok')} Salvar</button></div>`, 'dialogo-colar');
  const txt = d.querySelector('#txt-colar');
  const mostrarTom = () => {
    const { cifra: c, tom } = cifra.prepararColagem(txt.value);
    const detectado = tom || primeiroAcorde(c);
    d.querySelector('#tom-colar').textContent = detectado ? `Tom da cifra: ${detectado}` : '';
  };
  txt.addEventListener('input', mostrarTom);
  mostrarTom();
  if (!copiado) txt.focus();

  d.querySelector('#salvar-colar').addEventListener('click', async (e) => {
    const botao = e.currentTarget;
    const erro = d.querySelector('#erro-colar');
    const { cifra: texto, tom } = cifra.prepararColagem(txt.value);
    if (!texto) {
      erro.textContent = 'Cole a cifra no campo antes de salvar.';
      return txt.focus();
    }
    if (texto.length > 50000) {
      erro.textContent = 'Essa cifra é grande demais (máximo de 50 mil caracteres).';
      return;
    }
    const atual = api.musica(id);
    const tomAntigo = atual.tom || '';
    const tomCifra = tom || primeiroAcorde(texto);
    botaoCarregando(botao, true);
    try {
      await api.salvarMusica({ ...atual, cifra: texto, tom: tomCifra || tomAntigo || null });
      // A cifra veio em outro tom: os louvores que usavam o tom antigo continuam nele.
      if (tomAntigo && tomCifra && tomCifra !== tomAntigo) {
        for (const l of api.louvores()) {
          if (!l.itens.some((it) => it.musica_id === id && !it.tom)) continue;
          await api.salvarLouvor({ ...l, itens: l.itens.map((it) => (it.musica_id === id && !it.tom ? { ...it, tom: tomAntigo } : it)) });
        }
        aviso(`Cifra salva no tom ${tomCifra}. Nos louvores ela continua em ${tomAntigo}.`);
      } else aviso('Cifra salva.');
      d.close();
    } catch (err) {
      erro.textContent = err.message;
      botaoCarregando(botao, false);
    }
  });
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
            .map((l) => `<li><button class="item" data-id="${l.id}"><span class="item-txt"><span class="item-tit">${esc(l.nome)}</span>
              <span class="item-sub">${TIPOS[l.tipo]}${l.data ? ' · ' + formatarData(l.data) : ''}</span></span>${ic('mais')}</button></li>`)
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
        <label class="campo">Tom original<select name="tom">${opcoesTom(v.tom, { vazio: 'Detectar pela cifra' })}</select></label>
        <label class="campo">BPM<input name="bpm" type="number" inputmode="numeric" min="20" max="300" value="${v.bpm || ''}"></label>
        <label class="campo">Temas <small>(separe por vírgula)</small><input name="temas" maxlength="400" list="temas-sugeridos" value="${esc((v.temas || []).join(', '))}" placeholder="adoração, ceia, missões"></label>
        <datalist id="temas-sugeridos">${todosTemas.map((t) => `<option value="${esc(t)}">`).join('')}</datalist>
        <label class="campo largo">Link de referência <small>(YouTube, Spotify…)</small><input name="link" type="url" maxlength="500" value="${esc(v.link || '')}" placeholder="https://"></label>
      </div>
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
function vLouvores() {
  main.innerHTML = `<section class="pagina">
    <div class="cab-pagina">
      <div><p class="sobretitulo">${esc(NOME_MINISTERIO)}</p><h1>Louvores e Missões</h1></div>
      <a class="btn btn-primario" href="#/l/novo">${ic('mais')} Novo</a>
    </div>
    <div class="segmentado vidro filtro-tipo" role="group" aria-label="Filtrar por tipo">
      <button data-tipo="todos">Todos</button><button data-tipo="louvor">Louvor</button><button data-tipo="missao">Missão</button>
    </div>
    <div id="grupos"></div>
  </section>`;

  function atualizar() {
    main.querySelectorAll('[data-tipo]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tipo === filtroLouvores));
    const todos = api.louvores().filter((l) => filtroLouvores === 'todos' || l.tipo === filtroLouvores);
    const porNome = (a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true, sensitivity: 'base' });
    const proximos = todos.filter((l) => !l.data || l.data >= hoje()).sort((a, b) => (a.data || '9999').localeCompare(b.data || '9999') || porNome(a, b));
    const anteriores = todos.filter((l) => l.data && l.data < hoje()).sort((a, b) => b.data.localeCompare(a.data));
    const cartao = (l) => `<li><a class="item" href="#/l/${l.id}">
      <span class="selo selo-${l.tipo}">${TIPOS[l.tipo]}</span>
      <span class="item-txt"><span class="item-tit">${esc(l.nome)}</span>
      <span class="item-sub">${[l.data && formatarData(l.data), l.local, `${l.itens.length} música${l.itens.length === 1 ? '' : 's'}`].filter(Boolean).map(esc).join(' · ')}</span></span>
      ${ic('seta')}</a></li>`;
    const grupo = (titulo, lista) => (lista.length ? `<h2 class="titulo-grupo">${titulo}</h2><ul class="lista painel vidro">${lista.map(cartao).join('')}</ul>` : '');
    main.querySelector('#grupos').innerHTML =
      grupo('Próximos', proximos) + grupo('Anteriores', anteriores) ||
      `<div class="painel vidro vazio"><p>Nenhum louvor ou missão ainda. Crie um para montar a sequência de músicas.</p></div>`;
  }

  main.querySelector('.filtro-tipo').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tipo]');
    if (!b) return;
    filtroLouvores = b.dataset.tipo;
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
      <span class="selo selo-${l.tipo}">${TIPOS[l.tipo]}</span>
      <h1>${esc(l.nome)}</h1>
      <p class="item-sub">${[l.data && formatarData(l.data), l.local].filter(Boolean).map(esc).join(' · ')}</p>
      ${l.observacoes ? `<p class="obs">${esc(l.observacoes)}</p>` : ''}
    </header>
    <div class="barra vidro">
      <a class="btn btn-primario ${l.itens.length ? '' : 'desativado'}" href="#/palco/l/${l.id}" ${l.itens.length ? '' : 'aria-disabled="true" tabindex="-1"'}>${ic('palco')} Abrir no palco</a>
      <button class="btn" id="adicionar">${ic('mais')} Adicionar música</button>
      <span class="espaco"></span>
      <button class="btn-ic" id="baixar" aria-label="Baixar o louvor em texto" title="Baixar (.txt)">${ic('baixar')}</button>
      <a class="btn-ic" href="#/l/${l.id}/editar" aria-label="Editar dados do louvor" title="Editar">${ic('editar')}</a>
    </div>
    <ol class="lista painel vidro lista-louvor" id="itens">${linhas || '<li class="vazio">Nenhuma música ainda. Use “Adicionar música”.</li>'}</ol>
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

function vEditorLouvor(params, id) {
  let l = id ? api.louvor(id) : null;
  if (id && !l) return naoEncontrado('Louvor não encontrado.');
  let base = l;
  const v = l || { nome: '', tipo: 'louvor', data: '', local: '', observacoes: '' };

  main.innerHTML = `<section class="pagina">
    <a class="voltar" href="${l ? '#/l/' + l.id : '#/l'}">${ic('voltar')} Cancelar</a>
    <h1>${l ? 'Editar' : 'Novo louvor ou missão'}</h1>
    <form class="form painel vidro" id="form" novalidate>
      <fieldset class="campo largo tipo-escolha"><legend>Tipo</legend>
        <label><input type="radio" name="tipo" value="louvor" ${v.tipo === 'louvor' ? 'checked' : ''}> Louvor</label>
        <label><input type="radio" name="tipo" value="missao" ${v.tipo === 'missao' ? 'checked' : ''}> Missão</label>
      </fieldset>
      <div class="grade">
        <label class="campo largo">Nome *<input name="nome" required maxlength="200" value="${esc(v.nome)}" placeholder="Ex.: Louvor de domingo, Missão no bairro" autocomplete="off"></label>
        <label class="campo">Data<input name="data" type="date" value="${esc(v.data || '')}"></label>
        <label class="campo">Local<input name="local" maxlength="200" value="${esc(v.local || '')}" autocomplete="off"></label>
        <label class="campo largo">Observações<textarea name="observacoes" rows="3" maxlength="5000">${esc(v.observacoes || '')}</textarea></label>
      </div>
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
        nome,
        tipo: form.tipo.value,
        data: form.data.value || null,
        local: form.local.value.trim() || null,
        observacoes: form.observacoes.value.trim() || null,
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

// ---------- Modo palco ----------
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
  let fonte = pref.ler('fontePalco', innerWidth < 600 ? 18 : 26);
  let velocidade = pref.ler('velocidade', 3);
  let rolando = false;
  let quadro = 0;
  let travaTela = null;

  main.innerHTML = `<div class="palco">
    <header class="palco-topo">
      <a class="btn-ic" href="${saida}" aria-label="Sair do palco">${ic('fechar')}</a>
      <div class="palco-titulo"><strong id="p-tit"></strong><span id="p-sub"></span></div>
      <div class="grupo" role="group" aria-label="Tom">
        <button class="btn-ic" data-acao="menos" aria-label="Descer meio tom">${ic('menos')}</button>
        <output class="tom-atual" id="p-tom" aria-live="polite"></output>
        <button class="btn-ic" data-acao="mais" aria-label="Subir meio tom">${ic('mais')}</button>
      </div>
      <div class="grupo segmentado" role="group" aria-label="Exibição"><button data-modo="cifra">Cifra</button><button data-modo="letra">Letra</button></div>
      <div class="grupo" role="group" aria-label="Tamanho"><button class="btn-ic" data-acao="fonte-" aria-label="Diminuir letra">A−</button><button class="btn-ic" data-acao="fonte+" aria-label="Aumentar letra">A+</button></div>
      <div class="grupo" role="group" aria-label="Rolagem automática">
        <button class="btn-ic" data-acao="rolar" id="p-rolar" aria-label="Rolar sozinho">${ic('play')}</button>
        <button class="btn-ic" data-acao="vel-" aria-label="Mais devagar">${ic('menos')}</button>
        <output class="vel" id="p-vel" title="Velocidade"></output>
        <button class="btn-ic" data-acao="vel+" aria-label="Mais rápido">${ic('mais')}</button>
      </div>
      <button class="btn-ic" data-acao="tela" aria-label="Tela cheia">${ic('tela')}</button>
    </header>
    <div class="palco-corpo" id="p-corpo" tabindex="0"><div class="cifra cifra-palco" id="p-cifra"></div></div>
    ${
      fila.length > 1
        ? `<nav class="palco-nav" aria-label="Músicas do louvor">
      <button class="btn" data-acao="ant" id="p-ant">${ic('voltar')} <span></span></button>
      <span class="palco-pos" id="p-pos"></span>
      <button class="btn" data-acao="prox" id="p-prox"><span></span> ${ic('seta')}</button></nav>`
        : ''
    }
  </div>`;

  const corpo = main.querySelector('#p-corpo');
  const elCifra = main.querySelector('#p-cifra');

  function desenhar(rolarTopo = false) {
    const { m, semitons } = fila[indice];
    const bemol = cifra.usarBemol(m.tom, semitons, m.cifra);
    elCifra.innerHTML = cifra.renderizarCifra(cifra.transporTexto(m.cifra, semitons, bemol), modo);
    elCifra.classList.toggle('modo-letra', modo === 'letra');
    elCifra.style.setProperty('--fs', fonte + 'px');
    main.querySelector('#p-tit').textContent = m.titulo;
    main.querySelector('#p-sub').textContent = [nomeFila, m.artista].filter(Boolean).join(' · ');
    main.querySelector('#p-tom').textContent = m.tom ? cifra.transporTom(m.tom, semitons) : semitons ? (semitons > 0 ? '+' : '') + semitons : '—';
    main.querySelector('#p-vel').textContent = velocidade;
    main.querySelector('#p-rolar').innerHTML = ic(rolando ? 'pausa' : 'play');
    main.querySelector('#p-rolar').setAttribute('aria-label', rolando ? 'Parar rolagem' : 'Rolar sozinho');
    main.querySelectorAll('[data-modo]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.modo === modo));
    if (fila.length > 1) {
      const ant = main.querySelector('#p-ant');
      const prox = main.querySelector('#p-prox');
      ant.disabled = indice === 0;
      prox.disabled = indice === fila.length - 1;
      ant.querySelector('span').textContent = indice > 0 ? fila[indice - 1].m.titulo : 'Início';
      prox.querySelector('span').textContent = indice < fila.length - 1 ? fila[indice + 1].m.titulo : 'Fim';
      main.querySelector('#p-pos').textContent = `${indice + 1} de ${fila.length}`;
    }
    if (rolarTopo) corpo.scrollTop = 0;
  }

  function irPara(novo) {
    if (novo < 0 || novo >= fila.length) return;
    indice = novo;
    pararRolagem();
    desenhar(true);
    history.replaceState(null, '', `#/palco/l/${louvorId}?i=${indice}`);
  }

  let ultimoTempo = 0;
  let acumulado = 0;
  function passo(t) {
    if (!rolando) return;
    const dt = ultimoTempo ? (t - ultimoTempo) / 1000 : 0;
    ultimoTempo = t;
    acumulado += dt * (4 + velocidade * 6);
    if (acumulado >= 1) {
      const antes = corpo.scrollTop;
      corpo.scrollTop += Math.floor(acumulado);
      acumulado -= Math.floor(acumulado);
      if (corpo.scrollTop === antes && antes > 0) return pararRolagem(); // chegou ao fim
    }
    quadro = requestAnimationFrame(passo);
  }
  function pararRolagem() {
    rolando = false;
    cancelAnimationFrame(quadro);
    desenhar();
  }

  main.querySelector('.palco').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const f = fila[indice];
    if (b.dataset.modo) {
      modo = b.dataset.modo;
      pref.gravar('modoPalco', modo);
    }
    switch (b.dataset.acao) {
      case 'menos': f.semitons = f.semitons <= -11 ? 0 : f.semitons - 1; break;
      case 'mais': f.semitons = f.semitons >= 11 ? 0 : f.semitons + 1; break;
      case 'fonte-': fonte = Math.max(14, fonte - 2); pref.gravar('fontePalco', fonte); break;
      case 'fonte+': fonte = Math.min(56, fonte + 2); pref.gravar('fontePalco', fonte); break;
      case 'vel-': velocidade = Math.max(1, velocidade - 1); pref.gravar('velocidade', velocidade); break;
      case 'vel+': velocidade = Math.min(10, velocidade + 1); pref.gravar('velocidade', velocidade); break;
      case 'rolar':
        if (rolando) return pararRolagem();
        rolando = true;
        ultimoTempo = 0;
        quadro = requestAnimationFrame(passo);
        break;
      case 'tela':
        if (document.fullscreenElement) document.exitFullscreen();
        else document.documentElement.requestFullscreen?.().catch(() => aviso('Tela cheia não disponível neste aparelho.'));
        break;
      case 'ant': return irPara(indice - 1);
      case 'prox': return irPara(indice + 1);
    }
    desenhar();
  });

  // Pedal Bluetooth e teclado: ←/→ troca de música, PageUp/PageDown/espaço rolam.
  function teclas(e) {
    if (e.target.closest('input, select, textarea')) return;
    const pagina = corpo.clientHeight * 0.8;
    if (e.key === 'ArrowRight') irPara(indice + 1);
    else if (e.key === 'ArrowLeft') irPara(indice - 1);
    else if (e.key === 'PageDown' || (e.key === ' ' && !e.target.closest('button'))) corpo.scrollBy({ top: pagina, behavior: 'smooth' });
    else if (e.key === 'PageUp') corpo.scrollBy({ top: -pagina, behavior: 'smooth' });
    else if (e.key === 'Escape' && !document.fullscreenElement) location.hash = saida;
    else return;
    e.preventDefault();
  }
  document.addEventListener('keydown', teclas);

  // Mantém a tela acesa enquanto estiver no palco.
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
    rolando = false;
    cancelAnimationFrame(quadro);
    document.removeEventListener('keydown', teclas);
    document.removeEventListener('visibilitychange', aoVoltar);
    travaTela?.release().catch(() => {});
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  });
  desenhar(true);
  corpo.focus({ preventScroll: true });
}

// ---------- Ajustes ----------
function vAjustes() {
  const d = api.obter();
  const lixoM = d.musicas.filter((m) => m.excluida).sort(porTitulo);
  const lixoL = d.louvores.filter((l) => l.excluido);
  const semCifra = api.musicas().filter((m) => !m.cifra.trim()).sort(porTitulo);
  const ehIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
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
          ? `<p class="nota">Abra cada uma, toque em “Buscar cifra”, copie e toque em “Colar cifra”.</p>
            <ul class="lista">${semCifra.map((m) => `<li><a class="item" href="#/m/${m.id}"><span class="item-txt"><span class="item-tit">${esc(m.titulo)}</span><span class="item-sub">${esc([m.artista, ...(m.temas || [])].filter(Boolean).join(' · '))}</span></span>${ic('seta')}</a></li>`).join('')}</ul>`
          : '<p class="nota">Todas as músicas já têm cifra.</p>'
      }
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

  main.querySelector('#sinc')?.addEventListener('click', (e) => sincronizarAgora(true, e.currentTarget));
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
async function sincronizarAgora(avisar = false, botao = null) {
  if (api.modoLocal) return;
  if (botao) botaoCarregando(botao, true);
  statusEl.textContent = 'Atualizando…';
  statusEl.hidden = false;
  try {
    await api.sincronizar();
    ultimaSinc = Date.now();
    if (avisar) aviso('Repertório atualizado.');
  } catch (err) {
    if (avisar || !api.obter().sincronizadoEm) aviso(err.message, { erro: true });
  } finally {
    if (botao) botaoCarregando(botao, false);
    mostrarStatus();
  }
}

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
rotear();
sincronizarAgora();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('Service worker não registrado', e));
  let jaTinha = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (jaTinha) aviso('Nova versão do app disponível.', { acao: { rotulo: 'Recarregar', fn: () => location.reload() } });
    jaTinha = true;
  });
}
