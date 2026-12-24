# Calixtrão’s Mother Simulator — DUB edition REMIX

Corrida infinita em terceira pessoa para navegador, inspirada no jogo original de Windows Forms. O carro acelera sozinho. Uma colisão com o trânsito encerra a partida. Encostar na mureta reduz a velocidade e quebra o combo.

## Executar

Use Node.js 24 e npm. Rode `npm ci` e `npm run dev`, depois abra a URL local que o Vite imprimir. O jogo requer WebGL 2. Em aparelhos com desempenho limitado, selecione **Opções → Gráficos → Leve**.

## Menu principal

O navegador só libera som depois de uma interação com a página. Quando ele bloqueia o áudio, o jogo mostra **Começar** antes da abertura; com o som liberado ou desligado nas opções, a abertura começa sozinha. A música do menu entra assim que ela termina.

Em seguida, a câmera percorre a avenida até o prédio do menu. O menu fica disponível ao fim da animação, que não se repete ao voltar ao menu. Com **Movimento → Reduzido** ou **Gráficos → Leve**, o jogo abre diretamente no menu.

O logotipo e os botões acompanham a perspectiva da fachada 3D. Use ↑ e ↓ para escolher uma opção, Enter para confirmar ou toque diretamente no texto. As setas ← e → alternam a música da corrida.

Em **Opções → Movimento → Reduzido** ou **Gráficos → Leve**, a fachada fica estática. Sem WebGL 2, o menu usa a capa ilustrada e permite acessar as configurações. A garagem e a corrida exigem WebGL 2.

## Garagem

Em **Garagem (Valdecyr's custom)**, use ← e → ou toque nas setas para alternar entre o Renault Fluence, o Fiat Palio Fire, o Fiat Argo, o Hyundai HB20 e o VW Golf Reels. O Fluence, o Palio e o Golf são prata. O Argo é preto e o HB20 é branco com teto preto. O navegador salva o carro selecionado. Os cinco têm a mesma dirigibilidade e as mesmas regras de colisão.

### Experimento da oficina

Com `npm run dev`, abra `/?oficina` na URL local do Vite para entrar direto na oficina **Valdecyr's customs**. Use ← e → ou toque nas setas para trocar de carro. A câmera mantém o carro centralizado em vista de três quartos. Com **Movimento → Reduzido**, a troca é imediata após o carregamento. A prévia usa a mesma seleção salva do jogo. A garagem padrão continua disponível em `/` e no build de produção.

### Modelo 3D do Fluence

O Renault Fluence substitui o Calix GT 34. O jogo carrega a versão otimizada em `public/models/renault_fluence.glb`. Para gerá-la novamente a partir de `renault_fluence.glb` na raiz, execute `npm run convert:fluence`. O conversor ajusta a orientação e a escala, separa as rodas, simplifica as malhas, prepara os materiais e calcula o sombreamento dos vértices. As placas e os efeitos de luz são aplicados no jogo.

Modelo [Renault Fluence](https://sketchfab.com/3d-models/renault-fluence-473adbb15922457bb9fa247bc89c4cb9) de [Nieve5677](https://sketchfab.com/iori308408), adaptado sob licença [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Os créditos acompanham o modelo na pasta `public/models` e estão disponíveis na garagem.

### Modelo 3D do Palio

O arquivo original é `palio.skp`. O jogo carrega `public/models/palio.glb` ao selecionar o Palio. A conversão local com `npm run convert:palio` usa os nomes das peças e dos materiais desse arquivo específico. Ela centraliza a carroceria, prepara os eixos das quatro rodas, converte a textura das rodas e calcula o sombreamento dos vértices. Depois de alterar o modelo, gere o GLB de novo antes de executar `npm run build`.

### Modelo 3D do Argo

O jogo carrega `public/models/fiat_argo.glb` ao selecionar o Argo. Para gerar essa versão a partir de `fiat_argo.glb` na raiz, execute `npm run convert:argo`. A conversão ajusta a escala e a orientação, separa as quatro rodas, simplifica as malhas e mantém as texturas dos pneus e dos refletores. O modelo mantém o defletor de fábrica do HGT.

Modelo [FIAT Argo](https://sketchfab.com/3d-models/fiat-argo-5fd176af97884d1eabdce909f9a854ed) de [wjmatos](https://sketchfab.com/wjmatos), adaptado sob licença [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Os créditos estão disponíveis na garagem e em `public/models/fiat_argo.txt`.

### Modelo 3D do HB20

O jogo carrega `public/models/hyundai_hb20.glb` ao selecionar o Hyundai HB20. Para recriar o modelo, coloque o original `hyundai_hb20.glb` na raiz e execute `npm run convert:hb20`. O conversor descarta as peças de outros veículos, centraliza e orienta o hatch, separa as rodas com seus cubos e parafusos, simplifica as malhas e calcula o sombreamento dos vértices. Também separa os vidros dos faróis e os refletores das luzes de freio.

A conversão aplica a carroceria branca e o teto preto. As placas CALIX são montadas no jogo. O arquivo original não tem ponteira de escape. Para posicionar o nitro, o jogo acrescenta uma saída discreta sob o lado direito do para-choque traseiro.

Modelo [Hyundai HB20](https://sketchfab.com/3d-models/hyundai-hb20-30ae986eac7b4e7d8d4980d41c189735) de [Nieve5677](https://sketchfab.com/niev), adaptado sob licença [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Os créditos estão disponíveis na garagem e em `public/models/hyundai_hb20.txt`.

### Modelo 3D do VW Golf Reels

O Golf R32 Mk4 de 2002 tem teto inteiriço, sem teto solar. Traz a inscrição vertical 「夜の走り屋」 junto à coluna direita do para-brisa, do lado do passageiro. A textura acompanha a curvatura do vidro e fica incorporada ao GLB, sem depender das fontes instaladas no aparelho. A grade dianteira mantém apenas o emblema VW. O jogo adiciona a inscrição GOLF à tampa do porta-malas, as placas CALIX e o nitro na única saída de escape, à esquerda.

Para gerar `public/models/vw_golf.glb`, execute `npm run convert:golf` com o original `vw_golf.glb` na raiz e a textura `scripts/golf-glass.png`. A conversão ajusta escala e orientação, separa as quatro rodas, simplifica as malhas, aplica a pintura prata, integra o antigo painel do teto solar à carroceria, remove as inscrições R32, fecha o recorte do escape direito e calcula o sombreamento dos vértices.

Modelo [2002 Volkswagen Golf R32 Mk4](https://sketchfab.com/3d-models/2002-volkswagen-golf-r32-mk4-57fa4f06ba3e4eb09572796a4d76f546) de [Ddiaz Design](https://sketchfab.com/ddiaz-design). O original e a adaptação do Golf estão sob a licença [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) (Atribuição-NãoComercial-CompartilhaIgual). Os créditos estão disponíveis na garagem e em `public/models/vw_golf.txt`.

## Controles

| Ação | Teclas |
| --- | --- |
| Navegar e ajustar | Setas |
| Confirmar ou voltar | Enter ou Esc |
| Virar | A / D ou ← / → |
| Acelerar ou frear | W / S ou ↑ / ↓ |
| Fazer drift | Espaço + direção |
| Usar nitro | Shift |
| Alternar câmera | C |
| Próxima música | M |
| Pausar | Esc ou P |
| Tela cheia | F |

No celular, mantenha os botões da pista pressionados. Para usar o drift, toque na direção e no drift ao mesmo tempo. A música também pode ser trocada pela pausa.

## Pontuação

- Cada metro rende um ponto. O nitro dobra os pontos de distância.
- Pegue vácuo atrás de um carro, faça drift ou passe de raspão para recuperar nitro.
- Emende raspões com intervalos de até 4,5 segundos para chegar ao multiplicador de 8×.
- Cada trecho de 950 m tem um desafio que concede 500 pontos antes do multiplicador e até 40 unidades de nitro. A orla, o centro, o túnel e a ponte se repetem, com trânsito gerado durante a corrida.
- As cinco melhores pontuações, a personalização e as preferências ficam no armazenamento local do navegador.

## Trilha sonora

O projeto inclui os efeitos sonoros. As músicas do jogo original ainda precisam ser fornecidas. **Opções → Arquivos de música** permite carregar áudio do dispositivo para testar na sessão atual. Se o navegador bloquear o som e a abertura estiver desativada, a música começa na primeira interação.

No site publicado, o Worker entrega as músicas do bucket `calixtro-musicas` do Cloudflare R2 em `/music/`. Suba os MP3 na raiz do bucket com os nomes da tabela. Não é preciso compilar nem publicar de novo: o jogo encontra os arquivos ao abrir, e a troca de uma faixa pode levar até uma hora para aparecer por causa do cache.

Para usar a trilha no desenvolvimento local, coloque os arquivos com os nomes abaixo na pasta `src/music/`. Os MP3 são ignorados pelo Git. Reinicie o servidor ou execute `npm run build` após adicionar os arquivos. O Vite inclui na distribuição os arquivos encontrados nessa pasta.

| Uso | Arquivo |
| --- | --- |
| Tema do menu | `menu.mp3` |
| Eu queria mudar | `eu-queria-mudar.mp3` |
| Carro de malandro | `carro-de-malandro.mp3` |
| Estilo cachorro | `estilo-cachorro.mp3` |
| Chevette com nitro | `chevette-com-nitro.mp3` |

## Validação e distribuição

- `npm test` executa os testes de física, trânsito e pontuação.
- `npm run test:browser` inicia um servidor temporário, testa a interface em Chromium e encerra o servidor. Em uma máquina nova, instale o navegador de teste com `npx playwright install chromium`.
- `npm run build` verifica o TypeScript e cria a versão estática em `dist/`. Sirva a pasta na raiz de um site ou rode `npm run preview` para testar localmente. Abrir o HTML diretamente via file:// não inicia o jogo.

O renderizador usa Three.js. A simulação roda em passos de 1/120 s e pode ser testada sem uma GPU. A arte da capa e do horizonte foi criada com ImageGen, os efeitos com Sound e os carros da garagem foram adaptados dos modelos fornecidos. Os veículos do trânsito e cenários 3D são gerados pelo código. A gravação original não é carregada pelo jogo.
