// Utilidades compartilhadas pelas telas.

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Minúsculas e sem acento, para a busca achar "louvor" em "Louvôr".
export const semAcento = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

export function aviso(texto, { erro = false, acao } = {}) {
  const area = document.getElementById('avisos');
  const el = document.createElement('div');
  el.className = 'aviso vidro' + (erro ? ' aviso-erro' : '');
  el.setAttribute('role', erro ? 'alert' : 'status');
  el.textContent = texto;
  if (acao) {
    const b = document.createElement('button');
    b.className = 'btn btn-mini';
    b.textContent = acao.rotulo;
    b.addEventListener('click', acao.fn);
    el.append(' ', b);
  }
  area.append(el);
  setTimeout(() => el.classList.add('saindo'), acao ? 9000 : 3500);
  setTimeout(() => el.remove(), acao ? 9400 : 3900);
}

export function confirmar(mensagem, rotuloOk = 'Confirmar') {
  return new Promise((resolver) => {
    const d = document.createElement('dialog');
    d.className = 'dialogo vidro';
    d.innerHTML = `<p>${esc(mensagem)}</p>
      <div class="acoes"><button class="btn" value="nao">Cancelar</button><button class="btn btn-perigo" value="sim">${esc(rotuloOk)}</button></div>`;
    d.addEventListener('click', (e) => {
      if (e.target.matches('button')) d.close(e.target.value);
      else if (e.target === d) d.close('nao');
    });
    d.addEventListener('close', () => {
      resolver(d.returnValue === 'sim');
      d.remove();
    });
    document.body.append(d);
    d.showModal();
  });
}

// Janela com conteúdo livre; devolve o elemento <dialog> já aberto.
export function abrirDialogo(html, classe = '') {
  const d = document.createElement('dialog');
  d.className = 'dialogo vidro ' + classe;
  d.innerHTML = html;
  d.addEventListener('click', (e) => {
    if (e.target === d || e.target.closest('[data-fechar]')) d.close();
  });
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  d.showModal();
  return d;
}

export function baixarArquivo(nome, conteudo, tipo = 'text/plain;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([conteudo], { type: tipo }));
  const a = Object.assign(document.createElement('a'), { href: url, download: nome });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const nomeArquivo = (s) => semAcento(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'arquivo';

export function formatarData(iso) {
  if (!iso) return '';
  const [a, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${a}`;
}

export function formatarDataHora(iso) {
  if (!iso) return 'nunca';
  return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

export const pref = {
  ler(chave, padrao) {
    try {
      const v = localStorage.getItem('repertorio:pref:' + chave);
      return v === null ? padrao : JSON.parse(v);
    } catch {
      return padrao;
    }
  },
  gravar(chave, valor) {
    try {
      localStorage.setItem('repertorio:pref:' + chave, JSON.stringify(valor));
    } catch {
      /* ignora */
    }
  },
};
