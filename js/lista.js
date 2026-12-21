// Lê uma lista de músicas colada (WhatsApp, bloco de notas…) e acha cada uma no repertório pelo nome.
import { semAcento } from './util.js';

const limpo = (s) => semAcento(s).replace(/&/g, ' e ').replace(/[^a-z0-9]+/g, ' ').trim();
const RE_TOM_NO_FIM = /[\s\-–—|,:([]+(?:tom\s*[:=]?\s*)?([A-G][#b♯♭]?m?)[)\]]?\s*$/;

// Tira o que não é nome: "[12/12 20:00] Fulano:", numeração, marcadores, emojis e formatação.
function limparLinha(linha) {
  return linha
    .replace(/[\u200b-\u200f\u2060\ufeff]/g, '')
    .replace(/^\s*\[?\d{1,2}[/:]\d{1,2}[^\]\-–]{0,20}[\]\-–]\s*[^:]{1,40}:\s*/, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[\p{Extended_Pictographic}\ufe0f\u20e3*_~]/gu, (c) => (/[0-9#]/.test(c) ? c : ' '))
    .replace(/^\s*(?:[-–—•·▪►>]+|\d{1,3}\s*[.)ªº°\-–—:]+)\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function distancia(a, b) {
  let ant = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const at = [i];
    for (let j = 1; j <= b.length; j++) at[j] = Math.min(ant[j] + 1, at[j - 1] + 1, ant[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    ant = at;
  }
  return ant[b.length];
}

const contemFrase = (texto, frase) => ` ${texto} `.includes(` ${frase} `);

// 1 = mesmo nome; de 0,85 para cima é seguro; de 0,6 a 0,85 a pessoa precisa conferir.
function semelhanca(texto, titulo, artista) {
  if (!texto || !titulo) return 0;
  if (texto === titulo) return 1;
  const juntoA = texto.replace(/ /g, '');
  const juntoB = titulo.replace(/ /g, '');
  if (juntoA === juntoB) return 0.99;
  if (contemFrase(texto, titulo)) {
    const sobra = ` ${texto} `.replace(` ${titulo} `, ' ').trim().split(' ');
    const doArtista = artista ? sobra.filter((p) => artista.split(' ').includes(p)).length : 0;
    if (doArtista && doArtista >= sobra.length / 2) return 0.98;
    return 0.45 + 0.45 * (titulo.length / texto.length);
  }
  if (juntoA.length >= 4 && contemFrase(titulo, texto)) return 0.6 + 0.35 * (texto.length / titulo.length);
  const tamanho = Math.max(juntoA.length, juntoB.length);
  if (Math.min(juntoA.length, juntoB.length) / tamanho < 0.5) return 0;
  return 1 - distancia(juntoA, juntoB) / tamanho;
}

// Jeitos de ler a linha: inteira, sem o tom no fim, sem o momento ("Entrada: …") e sem o número solto.
function leituras(linha) {
  const saida = [{ texto: linha, tom: '' }];
  const somar = (f) => saida.push(...saida.map(f).filter(Boolean));
  somar(({ texto }) => {
    const m = texto.match(RE_TOM_NO_FIM);
    return m && m.index > 0 && { texto: texto.slice(0, m.index), tom: m[1].replace('♯', '#').replace('♭', 'b') };
  });
  somar(({ texto, tom }) => /^[^:]{2,30}:\s*\S/.test(texto) && { texto: texto.replace(/^[^:]+:\s*/, ''), tom });
  somar(({ texto, tom }) => /^\d{1,2}\s+\S/.test(texto) && { texto: texto.replace(/^\d+\s+/, ''), tom });
  return saida.map((l) => ({ ...l, chave: limpo(l.texto) }));
}

function procurar(linha, indice) {
  const jeitos = leituras(linha);
  const notas = indice
    .map(({ m, titulo, artista }) => {
      let melhor = { nota: 0, tom: '' };
      for (const j of jeitos) {
        const nota = semelhanca(j.chave, titulo, artista);
        if (nota > melhor.nota) melhor = { nota, tom: j.tom };
      }
      return { m, ...melhor };
    })
    .filter((x) => x.nota >= 0.45)
    .sort((a, b) => b.nota - a.nota);
  const [primeira, segunda] = notas;
  const achou = primeira && primeira.nota >= 0.6;
  // Duas músicas quase empatadas (ex.: mesmo título, artistas diferentes): melhor perguntar.
  const empate = segunda && primeira.nota < 1.01 && primeira.nota - segunda.nota < 0.04;
  const semTom = jeitos.filter((j) => j.tom)[0] || jeitos[0];
  return {
    linha,
    musicaId: achou ? primeira.m.id : '',
    certeza: !achou ? 'nao' : primeira.nota >= 0.85 && !empate ? 'sim' : 'duvida',
    tom: achou ? primeira.tom : semTom.tom,
    nome: (achou ? linha : semTom.texto).slice(0, 200),
    parecidas: notas.slice(0, 5).map((x) => x.m.id),
  };
}

// "Alimento, Pipoca, Vem, Vem, Espírito Santo": separa pelas vírgulas sem quebrar títulos que têm vírgula.
function separarLinhaUnica(linha, indice) {
  if (linha.includes(';')) return linha.split(';');
  const partes = linha.split(',');
  if (partes.length < 2 || procurar(limparLinha(linha), indice).certeza === 'sim') return [linha];
  const titulos = new Set(indice.map((x) => x.titulo));
  const saida = [];
  for (let i = 0; i < partes.length; ) {
    let n = Math.min(4, partes.length - i);
    while (n > 1 && !leituras(limparLinha(partes.slice(i, i + n).join(','))).some((l) => titulos.has(l.chave))) n--;
    saida.push(partes.slice(i, i + n).join(','));
    i += n;
  }
  return saida;
}

export function lerLista(texto, musicas) {
  const indice = musicas.map((m) => ({ m, titulo: limpo(m.titulo), artista: limpo(m.artista || '') }));
  let linhas = texto.split(/\r?\n/).filter((l) => l.trim());
  if (linhas.length === 1) linhas = separarLinhaUnica(linhas[0], indice);
  return linhas
    .map(limparLinha)
    .filter((l) => limpo(l) && !/:$/.test(l)) // "Comunhão:" sozinho é só o nome do momento
    .map((l) => procurar(l, indice));
}
