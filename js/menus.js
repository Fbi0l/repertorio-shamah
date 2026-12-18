// Barra de abas de vidro com indicador deslizante (estilo "Liquid Glass").

const nav = document.querySelector('.abas');
const links = [...nav.querySelectorAll('a[data-aba]')];

function abaDaRota(caminho) {
  if (caminho.startsWith('/l')) return 'louvores';
  if (caminho.startsWith('/ajustes')) return 'ajustes';
  return 'musicas';
}

export function atualizarAbas(caminho) {
  const atual = abaDaRota(caminho);
  links.forEach((a, i) => {
    const ativo = a.dataset.aba === atual;
    if (ativo) {
      a.setAttribute('aria-current', 'page');
      nav.style.setProperty('--i', i);
    } else a.removeAttribute('aria-current');
  });
}

// Setas esquerda/direita andam entre as abas.
nav.addEventListener('keydown', (e) => {
  if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  const i = links.indexOf(document.activeElement);
  if (i < 0) return;
  e.preventDefault();
  const prox = (i + (e.key === 'ArrowRight' ? 1 : -1) + links.length) % links.length;
  links[prox].focus();
});

// Apertar: leve "aperto" ao tocar (o CSS cuida do resto).
nav.addEventListener('pointerdown', (e) => e.target.closest('a')?.classList.add('apertando'));
nav.addEventListener('pointerup', () => links.forEach((a) => a.classList.remove('apertando')));
nav.addEventListener('pointerleave', () => links.forEach((a) => a.classList.remove('apertando')));
