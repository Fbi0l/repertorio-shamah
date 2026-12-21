// Favorito "Cifra": a pessoa o toca com a página da cifra aberta; ele acha a cifra ali mesmo
// (no navegador dela, uma página por vez) e abre o repertório em #/receber com o texto.
// O texto vai depois do #, parte do endereço que não é enviada ao servidor.

// Esta função roda dentro da página da cifra: não pode usar nada de fora dela.
function pegarCifra(destino) {
  const tudo = document.body.innerText;
  const nome = (s) => (document.querySelector(s)?.innerText || '').trim().slice(0, 200);
  const blocos = [...document.querySelectorAll('pre')].map((p) => p.innerText).filter((t) => t.trim());
  const tom = (tudo.match(/(?:^|\n)\s*tom:\s*([A-G][#b]?m?)(?![A-Za-z])/i) || [])[1];
  const texto = blocos.length ? (tom ? 'tom: ' + tom + '\n' : '') + blocos.join('\n\n') : tudo;
  location.href = destino + new URLSearchParams({ titulo: nome('h1'), artista: nome('h1 + h2, h2'), exata: blocos.length ? 1 : '', texto: texto.slice(0, 60000) });
}

export function codigoFavorito() {
  const destino = location.origin + location.pathname + '#/receber?';
  const codigo = pegarCifra.toString().replace(/\s*\n\s*/g, ' ');
  return 'javascript:' + encodeURIComponent(`(${codigo})(${JSON.stringify(destino)})`);
}
