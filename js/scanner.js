// Lê o print de uma cifra no próprio aparelho (Tesseract, em /vendor/leitor) e monta o texto
// no formato do app: acordes numa linha, letra embaixo, cada acorde sobre a sílaba certa.
// A imagem não sai do aparelho.
import { ehAcorde } from './cifra.js';
import { semAcento } from './util.js';

const PASTA = new URL('../vendor/leitor/', import.meta.url).href;
const LETRAS_DE_ACORDE = 'ABCDEFGabdgijmsu#0123456789/()+-°º';
const AREA_MAXIMA = 14e6; // limite de canvas dos iPhones, com folga

let leitor = null;
let informar = () => {};

function abrirLeitor() {
  leitor ??= (async () => {
    const { default: Tesseract } = await import('../vendor/leitor/tesseract.esm.min.js');
    return Tesseract.createWorker('por', 1, {
      workerPath: PASTA + 'worker.min.js',
      corePath: PASTA + 'tesseract-core-simd-lstm.wasm.js',
      langPath: PASTA.replace(/\/$/, ''),
      workerBlobURL: false,
      cacheMethod: 'none', // quem guarda é o service worker
      logger: (m) => informar(m),
    });
  })().catch((e) => {
    leitor = null; // deixa tentar de novo (ex.: a internet caiu no meio)
    throw e;
  });
  return leitor;
}

// Preto no branco: acordes coloridos ficam tão escuros quanto a letra, e tema escuro é invertido.
async function prepararImagem(arquivo) {
  const img = await createImageBitmap(arquivo);
  let escala = img.width < 1000 ? 3 : img.width < 1700 ? 2 : 1;
  escala = Math.min(escala, Math.sqrt(AREA_MAXIMA / (img.width * img.height)));
  const tela = document.createElement('canvas');
  tela.width = Math.round(img.width * escala);
  tela.height = Math.round(img.height * escala);
  const ctx = tela.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, tela.width, tela.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, tela.width, tela.height);
  img.close();
  const pixels = ctx.getImageData(0, 0, tela.width, tela.height);
  const p = pixels.data;
  let soma = 0;
  let n = 0;
  for (let i = 0; i < p.length; i += 404, n++) soma += p[i] + p[i + 1] + p[i + 2];
  const escuro = soma / n / 3 < 110;
  for (let i = 0; i < p.length; i += 4) {
    const v = escuro ? 255 - Math.max(p[i], p[i + 1], p[i + 2]) : Math.min(p[i], p[i + 1], p[i + 2]);
    p[i] = p[i + 1] = p[i + 2] = v;
  }
  ctx.putImageData(pixels, 0, 0);
  return tela;
}

// Trocas comuns do leitor em acordes (ex.: "D/FZ" é D/F#, "€9" é C9).
export function corrigirAcorde(token) {
  const t = token.replace(/[.,;:'"”’‘|]+$/, '').replace(/^['"“‘|<]+/, '');
  const inicio = t.replace(/^co$/, 'C9').replace(/^[<(]?(?:[€¢c]+C?|C[€¢c])(?=$|[^a-z])/, 'C').replace(/^6(?=$|[#bm/])/, 'G').replace(/^8(?=$|[#bm/])/, 'B');
  const sustenido = inicio.replace(/(^|\/)([ACDFG])(?:[HZz*fúüt£]+A?|4t?|i[tfl])(?=$|[m/(])/g, '$1$2#');
  if (/^[ACDFG]4m/.test(inicio)) return corrigirAcorde(inicio.replace('4', '#'));
  return [t, inicio, sustenido, sustenido.replace(/rn/g, 'm').replace(/[Il]/g, '/')].find(ehAcorde) || null;
}

const pareceAcorde = (p) => corrigirAcorde(p.text) !== null || /^[A-G€][^a-zà-ú\s]{0,6}$/.test(p.text) || /^[A-G].?(m|sus|add|dim|maj)[\d/(]/.test(p.text);

function saoAcordes(lista) {
  const palavras = lista.filter((p) => /[\p{L}\d]/u.test(p.text));
  if (!palavras.length) return false;
  const bons = palavras.filter(pareceAcorde).length;
  return bons / palavras.length >= 0.6;
}

// O leitor às vezes separa "F#m7" de "(b5)": junta o que está colado.
function juntarPedacos(palavras) {
  const saida = [];
  for (const p of palavras) {
    const antes = saida.at(-1);
    if (antes && (/^[(/#]/.test(p.text) || antes.text.endsWith('/')) && p.bbox.x0 - antes.bbox.x1 < larguraLetra([antes]) * 1.2) {
      antes.text += p.text;
      antes.confidence = Math.min(antes.confidence, p.confidence);
      antes.bbox = { ...antes.bbox, x1: p.bbox.x1, y0: Math.min(antes.bbox.y0, p.bbox.y0), y1: Math.max(antes.bbox.y1, p.bbox.y1) };
    } else saida.push({ text: p.text, confidence: p.confidence, bbox: { ...p.bbox } });
  }
  return saida;
}

// Lê de novo só um acorde, isolado e com margem branca, aceitando apenas letras de acorde.
async function relerAcorde(worker, tela, { x0, x1, y0, y1 }) {
  const folga = Math.round((y1 - y0) * 0.15);
  const margem = 30;
  const larg = x1 - x0 + folga * 2;
  const alt = y1 - y0 + folga * 2;
  const recorte = document.createElement('canvas');
  recorte.width = larg + margem * 2;
  recorte.height = alt + margem * 2;
  const ctx = recorte.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, recorte.width, recorte.height);
  ctx.drawImage(tela, x0 - folga, y0 - folga, larg, alt, margem, margem, larg, alt);
  const { data } = await worker.recognize(recorte);
  return { texto: corrigirAcorde(data.text.replace(/\s+/g, '')), certeza: data.confidence };
}

async function lerAcordes(worker, tela, palavras, duvidas) {
  const acordes = [];
  for (const p of juntarPedacos(palavras)) {
    if (!/[\p{L}\d€]/u.test(p.text)) continue;
    const primeira = corrigirAcorde(p.text);
    const segunda = await relerAcorde(worker, tela, p.bbox);
    let texto = primeira || segunda.texto;
    if (primeira && segunda.texto && primeira !== segunda.texto) {
      if (segunda.certeza > p.confidence) texto = segunda.texto;
      duvidas.push(texto); // as duas leituras discordam: a pessoa confere
    }
    if (!texto) {
      texto = p.text;
      duvidas.push(texto);
    }
    acordes.push({ x: p.bbox.x0, texto });
  }
  return acordes;
}

// "[Intro] G D" ou "Intro: G D": quantas palavras são o nome da parte (0 = não é parte).
function tamanhoRotulo(palavras) {
  const textos = palavras.map((p) => p.text);
  if (/^\[/.test(textos[0])) return textos.findIndex((t) => /\]/.test(t)) + 1;
  return textos.slice(0, 3).findIndex((t) => /^\p{L}.*:$/u.test(t)) + 1;
}

const linhasDe = (data) => (data.blocks || []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines)).filter((l) => l.words.length);

const larguraLetra = (palavras) => {
  const letras = palavras.reduce((s, p) => s + p.text.length, 0);
  return palavras.reduce((s, p) => s + p.bbox.x1 - p.bbox.x0, 0) / Math.max(1, letras);
};

// Escreve os acordes na coluna da letra que está embaixo de cada um.
function alinhar(acordes, letra) {
  const palavras = letra.words;
  const passo = larguraLetra(palavras);
  const inicio = palavras[0].bbox.x0;
  const recuo = Math.max(0, Math.round((inicio - acordes[0].x) / passo));
  let texto = ' '.repeat(recuo);
  const marcas = palavras.map((p, i) => {
    if (i) texto += ' ';
    const col = texto.length;
    texto += p.text;
    return { col, fim: texto.length, x0: p.bbox.x0, x1: p.bbox.x1 };
  });
  const ultima = marcas.at(-1);
  const coluna = (x) => {
    if (x < inicio) return Math.max(0, recuo - Math.round((inicio - x) / passo));
    const m = marcas.findLast((q) => q.x0 <= x + passo * 0.5);
    if (x <= m.x1) return m.col + Math.max(0, Math.round(((x - m.x0) / (m.x1 - m.x0)) * (m.fim - m.col)));
    return m === ultima ? m.fim + Math.round((x - m.x1) / passo) : m.fim;
  };
  let linha = '';
  for (const a of acordes) {
    const col = Math.max(coluna(a.x), linha ? linha.length + 1 : 0);
    linha = linha.padEnd(col) + a.texto;
  }
  return [linha, texto];
}

function montar(linhas) {
  const saida = [];
  linhas.forEach((l, i) => {
    const antes = linhas[i - 1];
    const altura = l.bbox.y1 - l.bbox.y0;
    if (antes && (l.rotulo || l.bbox.y0 - antes.bbox.y1 > altura * 1.6)) saida.push('');
    if (l.acordes) {
      const abaixo = linhas[i + 1];
      const perto = abaixo && abaixo.bbox.y0 - l.bbox.y1 < altura * 1.6;
      if (!l.rotulo && perto && !abaixo.acordes && !abaixo.rotulo) {
        saida.push(...alinhar(l.acordes, abaixo));
        abaixo.pronta = true;
      } else saida.push((l.rotulo ? l.rotulo + ' ' : '') + l.acordes.map((a) => a.texto).join('  '));
    } else if (!l.pronta) saida.push(l.rotulo || l.words.map((p) => p.text).join(' '));
  });
  return saida.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// Devolve { texto, duvidas }: duvidas são os acordes que a pessoa precisa conferir.
export async function lerPrint(arquivo, aoProgredir = () => {}) {
  informar = (m) => aoProgredir(m.status === 'recognizing text' ? m.progress : null);
  const tela = await prepararImagem(arquivo);
  const worker = await abrirLeitor();
  await worker.setParameters({ tessedit_pageseg_mode: '6', tessedit_char_whitelist: '' });
  const { data } = await worker.recognize(tela, {}, { blocks: true, text: false });
  informar = () => {};
  const linhas = linhasDe(data).filter((l) => l.confidence > 30);
  const duvidas = [];
  await worker.setParameters({ tessedit_pageseg_mode: '7', tessedit_char_whitelist: LETRAS_DE_ACORDE });
  for (const l of linhas) {
    const n = tamanhoRotulo(l.words);
    const resto = l.words.slice(n);
    const temAcordes = saoAcordes(resto);
    if (n && (temAcordes || !resto.length)) l.rotulo = l.words.slice(0, n).map((p) => p.text).join(' ').replace(/\][^\]]*$/, ']');
    if (temAcordes) l.acordes = await lerAcordes(worker, tela, resto, duvidas);
  }
  return { texto: montar(linhas), duvidas };
}

// Procura no texto lido o nome de uma música do repertório (o print costuma trazer o título no alto).
// Só olha o começo, antes da letra; se duas servirem, vale a que também tem o artista, depois o título maior.
export function acharMusica(texto, musicas) {
  const inicio = texto.split('\n').filter((l) => l.trim()).slice(0, 8).map(chave);
  const nota = (m) => {
    const titulo = chave(m.titulo);
    if (!titulo) return 0;
    const exata = inicio.includes(titulo);
    if (!exata && !(titulo.length >= 6 && inicio.some((l) => l.includes(titulo)))) return 0;
    const artista = chave(m.artista || '');
    return (exata ? 1000 : 0) + (artista && inicio.some((l) => l.includes(artista)) ? 500 : 0) + titulo.length;
  };
  const melhor = musicas.map((m) => ({ m, n: nota(m) })).sort((a, b) => b.n - a.n)[0];
  return melhor?.n ? melhor.m : null;
}

// Tira do alto do texto as linhas que só repetem o título e o artista da música.
export function tirarCabecalho(texto, musica) {
  const nomes = [musica.titulo, musica.artista].map((n) => chave(n || '')).filter(Boolean);
  let cheias = 0;
  return texto
    .split('\n')
    .filter((l) => !(l.trim() && cheias++ < 8 && nomes.includes(chave(l))))
    .join('\n');
}

const chave = (l) => semAcento(l).replace(/[^a-z0-9#]/g, '');

// Junta o print seguinte ao texto que já existe, sem repetir as linhas que aparecem nos dois.
export function juntarPrints(antes, depois) {
  if (!antes.trim()) return { texto: depois, repetidas: 0 };
  const a = antes.trimEnd().split('\n');
  const b = depois.split('\n');
  const cheias = (v) => v.map((l, i) => [chave(l), i]).filter(([c]) => c);
  const ca = cheias(a);
  const cb = cheias(b);
  for (let n = Math.min(ca.length, cb.length); n >= 2; n--) {
    // Uma linha em cada três pode ter saído um pouco diferente nas duas leituras.
    const iguais = cb.slice(0, n).filter(([c], i) => c === ca[ca.length - n + i][0]).length;
    if (iguais >= Math.max(2, Math.ceil((n * 2) / 3))) {
      return { texto: [...a, ...b.slice(cb[n - 1][1] + 1)].join('\n'), repetidas: n };
    }
  }
  return { texto: a.join('\n') + '\n\n' + depois, repetidas: 0 };
}
