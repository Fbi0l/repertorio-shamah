// Favorito "Cifra": a pessoa o toca com a página da cifra aberta; ele acha a cifra ali mesmo
// (no navegador dela, uma página por vez) e mostra um quadro com duas opções:
// "Guardar" (fica na área de transferência; o "Colar cifra" do app preenche sozinho) ou
// "Abrir no repertório" (vai para #/receber; o que vem depois do # não é enviado ao servidor).

// Esta função roda dentro da página da cifra: não pode usar nada de fora dela.
function pegarCifra(destino, marca) {
  const tudo = document.body.innerText;
  const nome = (s) => (document.querySelector(s)?.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 200);
  const blocos = [...document.querySelectorAll('pre')].map((p) => p.innerText).filter((t) => t.trim());
  const tom = (tudo.match(/(?:^|\n)\s*tom:\s*([A-G][#b]?m?)(?![A-Za-z])/i) || [])[1];
  const texto = (blocos.length ? (tom ? 'tom: ' + tom + '\n' : '') + blocos.join('\n\n') : tudo).slice(0, 55000);
  const dados = { titulo: nome('h1'), artista: nome('h1 + h2, h2'), exata: blocos.length ? '1' : '' };

  document.getElementById('shamah-cifra')?.remove();
  const criar = (tipo, texto, estilo) => Object.assign(document.createElement(tipo), { textContent: texto, style: 'font:600 16px/1.4 sans-serif;' + estilo });
  const quadro = criar('div', '', 'position:fixed;left:12px;right:12px;bottom:16px;z-index:2147483647;max-width:440px;margin:auto;padding:16px;border-radius:18px;background:#0a0a0a;color:#fff;border:1px solid #ffc700;box-shadow:0 8px 40px #000;text-align:left');
  quadro.id = 'shamah-cifra';
  const recado = criar('p', 'Cifra: ' + (dados.titulo || 'página aberta'), 'margin:0 0 12px;color:#fff');
  recado.setAttribute('role', 'status');
  const botao = (rotulo, cores, acao) => {
    const b = criar('button', rotulo, 'min-height:46px;margin:0 8px 8px 0;padding:0 16px;border-radius:999px;cursor:pointer;' + cores);
    b.onclick = acao;
    return b;
  };
  const escuro = 'background:#222;color:#fff;border:1px solid #666';
  const abrir = () => (location.href = destino + new URLSearchParams({ ...dados, texto }));
  const guardar = async () => {
    try {
      await navigator.clipboard.writeText(marca + JSON.stringify(dados) + '\n' + texto);
      recado.textContent = 'Cifra guardada. Abra o repertório e toque em “Colar cifra”.';
    } catch {
      recado.textContent = 'O navegador não deixou guardar. Use “Abrir no repertório”.';
    }
  };
  quadro.append(recado, botao('Guardar', 'background:#ffc700;color:#0a0a0a;border:0', guardar), botao('Abrir no repertório', escuro, abrir), botao('Fechar', escuro, () => quadro.remove()));
  document.body.append(quadro);
}

const MARCA = '#shamah ';

export function codigoFavorito() {
  const destino = location.origin + location.pathname + '#/receber?';
  const codigo = pegarCifra.toString().replace(/\s*\n\s*/g, ' ');
  return 'javascript:' + encodeURIComponent(`(${codigo})(${JSON.stringify(destino)},${JSON.stringify(MARCA)})`);
}

// Abre o que o "Guardar" deixou copiado; null quando a cópia veio de outro lugar.
export function abrirGuardada(copiado) {
  if (!copiado.startsWith(MARCA)) return null;
  const fim = copiado.search(/\r?\n/);
  try {
    const { titulo, artista, exata } = JSON.parse(copiado.slice(MARCA.length, fim));
    return { titulo: String(titulo || ''), artista: String(artista || ''), exata: exata === '1', texto: copiado.slice(fim).trimStart() };
  } catch {
    return null;
  }
}
