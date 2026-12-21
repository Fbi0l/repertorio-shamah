import { esc } from './util.js';

// Cifra: reconhece linhas de acordes, transpõe e renderiza.
// Formato aceito: "acordes em cima, letra embaixo" (como nos sites de cifra),
// seções como [Refrão] ou "Intro: G D", e acordes no meio da letra entre colchetes: [G]Letra.

const SUSTENIDOS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const BEMOIS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const INDICE = {
  C: 0, 'B#': 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, Fb: 4, 'E#': 5, F: 5,
  'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11, Cb: 11,
};
// Tons que se escrevem com bemol (índice da tônica).
const BEMOL_MAIOR = new Set([5, 10, 3, 8, 1]); // F Bb Eb Ab Db
const BEMOL_MENOR = new Set([2, 7, 0, 5, 10, 3]); // Dm Gm Cm Fm Bbm Ebm

export const TONS_MAIORES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
export const TONS_MENORES = ['Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Am', 'Bbm', 'Bm'];

const RE_ACORDE = /^([A-G][#b]?)((?:maj|min|dim|aug|sus|add|m|M|º|°|\+|-|\d|\(|\)|#|b|\/(?=\d)|\.)*)(?:\/([A-G][#b]?))?$/;
const RE_IGNORAVEL = /^(\|{1,2}|-+|\(?\d+x\)?|x\d+|\.{2,}|%|\/|\(|\)|~+)$/i;
const RE_SECAO_COLCHETE = /^(\s*\[[^\]]+\])(.*)$/;
const RE_SECAO_DOIS_PONTOS = /^(\s*[A-Za-zÀ-ú][A-Za-zÀ-ú0-9 º°\-]{0,24}:)(.*)$/;
const RE_INVISIVEL = /[\u200b-\u200d\u2060\ufeff]/g;
const RE_TAB = /^\s*[eBGDAEbgda]\s*[|:].*-/;

function analisarAcorde(token) {
  const m = token.match(/^(\(?)(.+?)(\)?)$/);
  const nucleo = m && m[2];
  const a = nucleo && nucleo.match(RE_ACORDE);
  if (!a) return null;
  return { abre: m[1], raiz: a[1], sufixo: a[2], baixo: a[3] || '', fecha: m[3] };
}

export const ehAcorde = (token) => analisarAcorde(token) !== null;

function moverNota(nota, semitons, bemol) {
  const i = INDICE[nota];
  if (i === undefined) return nota;
  const novo = (((i + semitons) % 12) + 12) % 12;
  return (bemol ? BEMOIS : SUSTENIDOS)[novo];
}

function transporToken(token, semitons, bemol) {
  const a = analisarAcorde(token);
  if (!a) return token;
  const baixo = a.baixo ? '/' + moverNota(a.baixo, semitons, bemol) : '';
  return a.abre + moverNota(a.raiz, semitons, bemol) + a.sufixo + baixo + a.fecha;
}

function ehLinhaDeAcordes(texto) {
  const tokens = texto.trim().split(/\s+/).filter(Boolean);
  if (!tokens.length) return false;
  let acordes = 0;
  for (const t of tokens) {
    if (ehAcorde(t)) acordes++;
    else if (!RE_IGNORAVEL.test(t)) return false;
  }
  return acordes > 0;
}

// Divide uma linha de seção em rótulo + resto (que pode ter acordes).
function dividirSecao(linha) {
  const c = linha.match(RE_SECAO_COLCHETE);
  if (c) {
    const interno = c[1].trim().slice(1, -1).trim();
    if (!ehAcorde(interno) && (c[2].trim() === '' || ehLinhaDeAcordes(c[2]))) return { rotulo: c[1], resto: c[2] };
  }
  const d = linha.match(RE_SECAO_DOIS_PONTOS);
  if (d && (d[2].trim() === '' || ehLinhaDeAcordes(d[2]))) return { rotulo: d[1], resto: d[2] };
  return null;
}

export function classificar(linha) {
  linha = linha.replace(RE_INVISIVEL, '');
  if (!linha.trim()) return 'vazia';
  if (RE_TAB.test(linha)) return 'tab';
  if (dividirSecao(linha)) return 'secao';
  if (ehLinhaDeAcordes(linha)) return 'acordes';
  return 'letra';
}

// Troca os acordes mantendo cada um na mesma coluna (para não desalinhar da letra).
function transporLinhaAcordes(linha, semitons, bemol) {
  let saida = '';
  for (const m of linha.matchAll(/\S+/g)) {
    const novo = transporToken(m[0], semitons, bemol);
    let pos = m.index;
    if (saida.length > 0 && pos <= saida.length) pos = saida.length + 1;
    saida += ' '.repeat(pos - saida.length) + novo;
  }
  return saida;
}

const RE_INLINE = /\[([^\]\n]{1,12})\]/g;

function transporInline(linha, semitons, bemol) {
  return linha.replace(RE_INLINE, (inteiro, dentro) => (ehAcorde(dentro) ? `[${transporToken(dentro, semitons, bemol)}]` : inteiro));
}

// Sites de cifra colocam caracteres invisíveis (espaço de largura zero) antes dos acordes;
// eles impedem reconhecer a linha de acordes, então saem sempre.
function normalizar(texto) {
  return String(texto || '')
    .replace(RE_INVISIVEL, '')
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, '    ');
}

export function semitonsEntre(tomOrigem, tomDestino) {
  const a = INDICE[(tomOrigem || '').match(/^[A-G][#b]?/)?.[0]];
  const b = INDICE[(tomDestino || '').match(/^[A-G][#b]?/)?.[0]];
  if (a === undefined || b === undefined) return 0;
  let d = (((b - a) % 12) + 12) % 12;
  if (d > 6) d -= 12;
  return d;
}

function ehMenor(tom) {
  const s = (tom || '').replace(/^[A-G][#b]?/, '');
  return /^m(?!aj)/.test(s);
}

// Decide se o tom de destino se escreve com bemóis.
export function usarBemol(tomOriginal, semitons, texto = '') {
  const m = (tomOriginal || '').match(/^([A-G][#b]?)/);
  if (m && INDICE[m[1]] !== undefined) {
    const destino = (((INDICE[m[1]] + semitons) % 12) + 12) % 12;
    return ehMenor(tomOriginal) ? BEMOL_MENOR.has(destino) : BEMOL_MAIOR.has(destino);
  }
  const bem = (texto.match(/\b[A-G]b/g) || []).length;
  const sus = (texto.match(/\b[A-G]#/g) || []).length;
  return bem > sus;
}

export function transporTom(tom, semitons) {
  if (!tom || !semitons) return tom || '';
  const m = tom.match(/^([A-G][#b]?)(.*)$/);
  if (!m) return tom;
  return moverNota(m[1], semitons, usarBemol(tom, semitons)) + m[2];
}

export function transporTexto(texto, semitons, bemol) {
  const t = normalizar(texto);
  if (!semitons) return t;
  return t
    .split('\n')
    .map((linha) => {
      const tipo = classificar(linha);
      if (tipo === 'acordes') return transporLinhaAcordes(linha, semitons, bemol);
      if (tipo === 'secao') {
        const s = dividirSecao(linha);
        return s.rotulo + (s.resto.trim() ? ' ' + transporLinhaAcordes(s.resto.trimStart(), semitons, bemol) : '');
      }
      if (tipo === 'letra') return transporInline(linha, semitons, bemol);
      return linha;
    })
    .join('\n');
}

function htmlAcordes(texto) {
  return esc(texto).replace(/\S+/g, (t) => (ehAcorde(t) ? `<b class="ac">${t}</b>` : t));
}

function htmlLetra(linha, modo) {
  let html = '';
  let ultimo = 0;
  for (const m of linha.matchAll(RE_INLINE)) {
    html += esc(linha.slice(ultimo, m.index));
    if (ehAcorde(m[1])) {
      if (modo === 'cifra') html += `<b class="ac ac-in">${esc(m[1])}</b>`;
    } else html += esc(m[0]);
    ultimo = m.index + m[0].length;
  }
  return html + esc(linha.slice(ultimo));
}

// Recebe o texto já transposto e devolve HTML seguro.
export function renderizarCifra(texto, modo = 'cifra') {
  const saida = [];
  let vaziaAntes = true;
  for (const linha of normalizar(texto).split('\n')) {
    const tipo = classificar(linha);
    if (modo === 'letra' && (tipo === 'acordes' || tipo === 'tab')) continue;
    if (tipo === 'vazia') {
      if (modo === 'letra' && vaziaAntes) continue;
      saida.push('<div class="ln vazia"></div>');
      vaziaAntes = true;
      continue;
    }
    vaziaAntes = false;
    if (tipo === 'secao') {
      const s = dividirSecao(linha);
      const rotulo = s.rotulo.trim().replace(/^\[|\]$|:$/g, '');
      const resto = modo === 'cifra' && s.resto.trim() ? ` <span class="sec-ac">${htmlAcordes(s.resto.trim())}</span>` : '';
      saida.push(`<div class="ln secao"><span class="sec-rot">${esc(rotulo)}</span>${resto}</div>`);
    } else if (tipo === 'acordes') saida.push(`<div class="ln acordes">${htmlAcordes(linha)}</div>`);
    else if (tipo === 'tab') saida.push(`<div class="ln tab">${esc(linha)}</div>`);
    else saida.push(`<div class="ln letra">${htmlLetra(linha, modo)}</div>`);
  }
  return saida.join('');
}

// Limpa uma cifra colada de um site: tira a linha "tom: X" (e devolve o tom) e espaços sobrando.
export function prepararColagem(bruto) {
  let tom = '';
  const linhas = normalizar(bruto)
    .replace(/\u00a0/g, ' ')
    .split('\n')
    .filter((l) => {
      if (l.startsWith('#shamah ')) return false; // identificação posta pelo favorito "Cifra"
      const m = l.match(/^\s*tom:\s*([A-G][#b]?(?:m(?!aj))?)/i);
      if (!m) return true;
      if (!tom) tom = m[1][0].toUpperCase() + m[1].slice(1);
      return false;
    });
  return { cifra: linhas.join('\n').replace(/^(\s*\n)+/, '').replace(/\s+$/, ''), tom };
}

const RE_TOM = /(?:^|\n)[ \t]*tom:\s*([A-G][#b]?(?:m(?!aj))?)(?![\p{L}\d])/iu;
const RE_FIM_DA_CIFRA = /^\s*(\d+ )?(coment[áa]rios?|composi[çc][ãa]o|colabora[çc][ãa]o|enviar|imprimir|v[íi]deo ?aulas?|outras cifras|mais (m[úu]sicas|acessadas))\b/i;
const temMusica = (l) => ['acordes', 'tab', 'secao'].includes(classificar(l));

// Recebe a página inteira copiada (texto e, se houver, o HTML) e devolve só a cifra.
// `cabecalho` são as linhas de cima, onde fica o nome da música; `removidas`, quantas linhas saíram.
export function extrairDaPagina(texto, html = '') {
  const linhas = normalizar(texto).replace(/\u00a0/g, ' ').split('\n');
  const cheias = (v) => v.filter((l) => l.trim()).length;
  const nada = { cifra: texto, cabecalho: linhas.slice(0, 8), titulo: '', removidas: 0 };
  const doc = html ? new DOMParser().parseFromString(html, 'text/html') : null;
  const titulo = doc?.querySelector('h1')?.textContent.trim().replace(/\s+/g, ' ') || '';

  // Os sites de cifra põem a cifra num bloco <pre>: quando ele veio na cópia, é o recorte exato.
  doc?.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  const blocos = [...(doc?.querySelectorAll('pre') || [])]
    .map((p) => normalizar(p.textContent))
    .filter((t) => t.split('\n').filter((l) => classificar(l) === 'acordes').length >= 2);
  let cifra = blocos.join('\n\n');
  let cabecalho;
  if (cifra) {
    const primeira = cifra.split('\n').find((l) => l.trim()).trim();
    const i = linhas.findIndex((l) => l.trim() === primeira);
    cabecalho = i > 0 ? linhas.slice(0, i) : [];
  } else {
    // Sem o bloco: fica com o maior trecho em que as linhas de acordes aparecem perto umas das outras.
    let grupo = null;
    let melhor = null;
    let distancia = 0;
    linhas.forEach((l, i) => {
      if (!l.trim()) return;
      if (!temMusica(l)) return void distancia++;
      if (!grupo || distancia > 8) grupo = { ini: i, fim: i, acordes: 0 };
      distancia = 0;
      grupo.fim = i;
      if (classificar(l) === 'acordes') grupo.acordes++;
      if (!melhor || grupo.acordes > melhor.acordes) melhor = grupo;
    });
    if (!melhor || melhor.acordes < 2) return { ...nada, titulo };
    // Menus com letras soltas (A, B, C) parecem acordes: a cifra só começa depois do título e do tom.
    linhas.slice(0, melhor.fim).forEach((l, i) => {
      if (i >= melhor.ini && ((titulo && l.trim() === titulo) || RE_TOM.test(l))) melhor.ini = i + 1;
    });
    let fim = melhor.fim + 1; // e vai até a letra embaixo do último acorde
    while (fim < linhas.length && fim <= melhor.fim + 4 && linhas[fim].trim() && !RE_FIM_DA_CIFRA.test(linhas[fim])) fim++;
    cabecalho = linhas.slice(0, melhor.ini);
    cifra = linhas.slice(melhor.ini, fim).join('\n');
  }
  const removidas = cheias(linhas) - cheias(cifra.split('\n'));
  // Poucas linhas a mais: não é uma página, é a própria cifra (pode ter letra sem acorde no fim).
  if (removidas < 8) return { ...nada, titulo };
  const tom = !RE_TOM.test(cifra) && cabecalho.join('\n').match(RE_TOM);
  return { cifra: (tom ? `tom: ${tom[1]}\n` : '') + cifra.trim(), cabecalho, titulo, removidas };
}

// Versão em texto puro (para baixar). No modo letra, tira acordes e tablaturas.
export function textoParaBaixar(texto, modo = 'cifra') {
  const t = normalizar(texto);
  if (modo === 'cifra') return t;
  return t
    .split('\n')
    .filter((l) => !['acordes', 'tab'].includes(classificar(l)))
    .map((l) => (classificar(l) === 'secao' ? dividirSecao(l).rotulo.trim() : l.replace(RE_INLINE, (x, d) => (ehAcorde(d) ? '' : x))))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n');
}
