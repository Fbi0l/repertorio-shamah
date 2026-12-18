// Acesso aos dados: Supabase via REST (sem biblioteca) + cópia local para funcionar offline.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

export const modoLocal = !SUPABASE_URL || !SUPABASE_ANON_KEY;
const CHAVE = modoLocal ? 'repertorio:local:v1' : 'repertorio:cache:v1';
const BASE = SUPABASE_URL.replace(/\/+$/, '') + '/rest/v1/';

export class ErroApp extends Error {}

let dados = carregar();

function carregar() {
  try {
    const d = JSON.parse(localStorage.getItem(CHAVE) || 'null');
    if (d && Array.isArray(d.musicas) && Array.isArray(d.louvores)) return d;
  } catch {
    /* cache corrompido: começa vazio */
  }
  return { musicas: [], louvores: [], sincronizadoEm: null };
}

function guardar() {
  try {
    localStorage.setItem(CHAVE, JSON.stringify(dados));
  } catch {
    console.warn('Não foi possível salvar a cópia offline (armazenamento cheio?).');
  }
  window.dispatchEvent(new CustomEvent('dados'));
}

export const obter = () => dados;
export const musicas = () => dados.musicas.filter((m) => !m.excluida);
export const louvores = () => dados.louvores.filter((l) => !l.excluido);
export const musica = (id) => dados.musicas.find((m) => m.id === id);
export const louvor = (id) => dados.louvores.find((l) => l.id === id);

function cabecalhos(extra = {}) {
  const h = { apikey: SUPABASE_ANON_KEY, ...extra };
  // Chaves anon antigas são JWT e vão também no Authorization; as novas (sb_publishable_) não.
  if (SUPABASE_ANON_KEY.startsWith('eyJ')) h.Authorization = `Bearer ${SUPABASE_ANON_KEY}`;
  return h;
}

async function rest(caminho, { metodo = 'GET', corpo } = {}) {
  const extra = corpo !== undefined ? { 'Content-Type': 'application/json', Prefer: 'return=representation' } : {};
  let resp;
  try {
    resp = await fetch(BASE + caminho, {
      method: metodo,
      headers: cabecalhos(extra),
      body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new ErroApp('Não foi possível falar com o servidor. Verifique a internet.');
  }
  if (!resp.ok) {
    let detalhe = '';
    try {
      detalhe = (await resp.json()).message || '';
    } catch {
      /* sem corpo */
    }
    console.error('Supabase', resp.status, detalhe);
    if (resp.status === 400 && /check constraint/i.test(detalhe)) throw new ErroApp('Algum campo está grande demais ou inválido.');
    if (resp.status === 401 || resp.status === 403) throw new ErroApp('O servidor recusou o acesso. Confira a chave em js/config.js e as regras do banco.');
    throw new ErroApp('O servidor respondeu com erro. Tente de novo em instantes.');
  }
  return resp.status === 204 ? null : resp.json();
}

function juntar(doServidor, locais) {
  const mapa = new Map(doServidor.map((r) => [r.id, r]));
  for (const r of locais) {
    const s = mapa.get(r.id);
    if (!s || r.atualizado_em > s.atualizado_em) mapa.set(r.id, r);
  }
  return [...mapa.values()];
}

let sincronizando = null;

export function sincronizar() {
  if (modoLocal) return Promise.resolve(false);
  if (!sincronizando) {
    sincronizando = (async () => {
      const [m, l] = await Promise.all([
        rest('musicas?select=*&order=titulo.asc&limit=5000'),
        rest('louvores?select=*&order=data.desc.nullslast,criado_em.desc&limit=5000'),
      ]);
      // Junta com o que está no aparelho: se algo foi salvo enquanto a busca acontecia,
      // a versão mais nova vence (o app nunca apaga registros, só marca como excluídos).
      dados = { musicas: juntar(m, dados.musicas), louvores: juntar(l, dados.louvores), sincronizadoEm: new Date().toISOString() };
      guardar();
      return true;
    })().finally(() => {
      sincronizando = null;
    });
  }
  return sincronizando;
}

function exigirConexao() {
  if (!modoLocal && !navigator.onLine) {
    throw new ErroApp('Você está offline. Dá para ver tudo, mas para salvar precisa de internet.');
  }
}

function novoId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (crypto.getRandomValues(new Uint8Array(1))[0] & 15) >> 0;
    return (c === 'x' ? r : (r & 3) | 8).toString(16);
  });
}

async function salvar(tabela, registro) {
  exigirConexao();
  const { id, atualizado_em: versao, criado_em: _c, ...campos } = registro;
  let salvo;
  if (modoLocal) {
    const agora = new Date().toISOString();
    salvo = id ? { ...dados[tabela].find((r) => r.id === id), ...campos, atualizado_em: agora } : { id: novoId(), ...campos, criado_em: agora, atualizado_em: agora };
  } else if (id) {
    // Só grava se ninguém alterou desde que você abriu (evita apagar a edição de outra pessoa).
    const filtro = `${tabela}?id=eq.${encodeURIComponent(id)}` + (versao ? `&atualizado_em=eq.${encodeURIComponent(versao)}` : '');
    const linhas = await rest(filtro, { metodo: 'PATCH', corpo: campos });
    if (!linhas.length) {
      await sincronizar().catch(() => {});
      const erro = new ErroApp('Alguém da banda alterou isso antes de você. Os dados foram atualizados: confira e salve de novo.');
      erro.conflito = true;
      throw erro;
    }
    [salvo] = linhas;
  } else {
    [salvo] = await rest(tabela, { metodo: 'POST', corpo: campos });
  }
  // Pega a lista só agora: uma atualização pode ter trocado os dados enquanto esperávamos o servidor.
  const lista = dados[tabela];
  const i = lista.findIndex((r) => r.id === salvo.id);
  if (i >= 0) lista[i] = salvo;
  else lista.push(salvo);
  guardar();
  return salvo;
}

const CAMPOS_MUSICA = ['titulo', 'artista', 'tom', 'bpm', 'temas', 'cifra', 'link', 'excluida'];
const CAMPOS_LOUVOR = ['nome', 'tipo', 'data', 'local', 'observacoes', 'itens', 'excluido'];

function filtrar(obj, campos) {
  const r = { id: obj.id, atualizado_em: obj.atualizado_em };
  for (const c of campos) if (c in obj) r[c] = obj[c];
  return r;
}

export const salvarMusica = (m) => salvar('musicas', filtrar(m, CAMPOS_MUSICA));
export const salvarLouvor = (l) => salvar('louvores', filtrar(l, CAMPOS_LOUVOR));

// Exclusão é "para a lixeira": nada é apagado de verdade, dá para restaurar em Ajustes.
export const excluirMusica = (m, excluida = true) => salvarMusica({ id: m.id, atualizado_em: m.atualizado_em, excluida });
export const excluirLouvor = (l, excluido = true) => salvarLouvor({ id: l.id, atualizado_em: l.atualizado_em, excluido });

export function semearExemplo() {
  if (!modoLocal || dados.musicas.length || dados.louvores.length) return;
  const agora = new Date().toISOString();
  const id = novoId();
  dados.musicas.push({
    id,
    titulo: 'Música de exemplo',
    artista: 'Ministério',
    tom: 'G',
    bpm: 72,
    temas: ['exemplo'],
    link: null,
    excluida: false,
    criado_em: agora,
    atualizado_em: agora,
    cifra: `[Intro] G  D  Em  C

[Verso]
G                 D
Esta é uma música de exemplo
Em                C
Cole aqui a cifra da sua banda
G                 D/F#
Acordes na linha de cima
Em          C          D
Letra logo embaixo

[Refrão]
C         G
Toque no + ou no −
D           Em
Para mudar o tom
C          G          D
Tudo funciona sem internet`,
  });
  dados.louvores.push({
    id: novoId(),
    nome: 'Louvor de exemplo',
    tipo: 'louvor',
    data: agora.slice(0, 10),
    local: '',
    observacoes: '',
    itens: [{ musica_id: id, tom: 'A' }],
    excluido: false,
    criado_em: agora,
    atualizado_em: agora,
  });
  guardar();
}
