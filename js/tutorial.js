// Tutorial em passos: abre sozinho na primeira vez em cada aparelho e pelo botão "?" do topo.
import { abrirDialogo, pref } from './util.js';

const PASSOS = [
  ['musica', 'Bem-vindo ao repertório', '<p>Aqui ficam as músicas do ministério, com cifra e letra. O que uma pessoa coloca ou altera <strong>aparece para a banda toda</strong>.</p><p>Na aba <strong>Músicas</strong>, procure pelo nome, artista, tema ou até um trecho da letra.</p>'],
  ['mais', 'Mude o tom', '<p>Dentro da música, toque em <strong>−</strong> ou <strong>+</strong> para descer ou subir meio tom. Isso muda só a sua tela, não a da banda.</p><p>Escolha <strong>Cifra</strong> ou <strong>Letra</strong> e ajuste o tamanho com <strong>A−</strong> e <strong>A+</strong>.</p>'],
  ['lista', 'Monte louvores e missões', '<p>Na aba <strong>Louvores</strong> fica a sequência de músicas de cada dia, com o tom escolhido para cada uma.</p><p>Já tem a lista pronta no WhatsApp? Toque em <strong>Criar de uma lista</strong>, cole e o app reconhece as músicas pelo nome.</p><p>Com uma música aberta, <strong>Pôr num louvor</strong> leva a música com o tom que está na tela.</p>'],
  ['palco', 'Toque com o modo Palco', '<p>O botão <strong>Palco</strong> deixa a tela preta e a cifra sobe sozinha, na velocidade que você escolher.</p><p>Toque na tela para mostrar os controles, pausar ou continuar.</p>'],
  ['scanner', 'Traga uma cifra', '<p>Falta a cifra de uma música? Você pode:</p><ul><li>usar o favorito <strong>Cifra</strong>, que lê a página aberta no navegador;</li><li>copiar a página e tocar em <strong>Colar cifra</strong>;</li><li>tocar em <strong>Ler print</strong>, se só tiver a imagem.</li></ul><p><a href="#/ajustes" data-passo-a-passo>Ver o passo a passo em Ajustes</a></p>'],
  ['baixar', 'Use sem internet', '<p>Depois de aberto uma vez com internet, o repertório funciona mesmo offline. Só para salvar mudanças é preciso estar conectado.</p><p>Em <strong>Ajustes</strong> você vê como instalar no celular. No topo, as <strong>setas</strong> buscam as novidades da banda e do app, e o <strong>?</strong> abre este tutorial.</p>'],
];

function abrirTutorial() {
  pref.gravar('tutorial', true);
  let atual = 0;
  const d = abrirDialogo('<div class="tutorial-passo" tabindex="-1" aria-live="polite"></div><div class="acoes"></div>', 'tutorial');
  d.setAttribute('aria-label', 'Tutorial do repertório');
  const passo = d.querySelector('.tutorial-passo');
  const acoes = d.querySelector('.acoes');

  function mostrar(n) {
    passo.style.setProperty('--lado', n < atual ? -1 : 1);
    atual = n;
    passo.classList.remove('troca');
    void passo.offsetWidth; // recomeça a animação a cada passo
    if (acoes.innerHTML) passo.classList.add('troca');
    const [icone, titulo, texto] = PASSOS[n];
    const ultimo = n === PASSOS.length - 1;
    passo.innerHTML = `<p class="tutorial-conta">Passo ${n + 1} de ${PASSOS.length}</p>
      <span class="tutorial-ic"><svg class="ic" aria-hidden="true"><use href="#i-${icone}"/></svg></span><h2>${titulo}</h2>${texto}`;
    acoes.innerHTML = `${ultimo ? '' : '<button class="btn" data-fechar>Pular</button>'}<span class="espaco"></span>
      ${n ? '<button class="btn" data-ir="-1">Voltar</button>' : ''}
      ${ultimo ? '<button class="btn btn-primario" data-fechar>Começar</button>' : '<button class="btn btn-primario" data-ir="1">Próximo</button>'}`;
    acoes.querySelector('.btn-primario').focus();
  }

  d.addEventListener('click', (e) => {
    const b = e.target.closest('[data-ir]');
    if (b) mostrar(atual + Number(b.dataset.ir));
    if (e.target.closest('[data-passo-a-passo]')) {
      d.close();
      // Espera a tela de Ajustes ser montada.
      setTimeout(() => document.getElementById('trazer-cifra')?.scrollIntoView(), 150);
    }
  });
  mostrar(0);
}

document.getElementById('abrir-tutorial').addEventListener('click', abrirTutorial);

// Não interrompe quem chegou no palco, num editor ou com uma cifra vinda do favorito: fica para a próxima.
export function tutorialNaPrimeiraVez(caminho) {
  if (!pref.ler('tutorial', false) && !/^\/(palco|receber)|\/(novo|editar)/.test(caminho)) abrirTutorial();
}
