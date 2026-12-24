---
name: adicionar-carro
description: Integra, substitui ou ajusta carros 3D dirigíveis em Calixtrão’s Mother Simulator. Use para importar GLB ou SketchUp (SKP), incluir um modelo na garagem e na corrida, ou corrigir a fidelidade de rodas, pintura, placas, lanternas, aerofólio, escape e nitro. O trânsito gerado por código fica fora deste fluxo.
---

# Adicionar um carro à garagem

Use o modelo e as fotos fornecidos para reproduzir a versão pedida. Identifique se o pedido é **adicionar**, **substituir** ou **corrigir um detalhe**. Ao adicionar, mantenha os carros e a seleção atual. Ao corrigir um acessório, comece pelas medições do GLB publicado e pela função do carro em `src/player-cars.ts`. Só reconverta se a mudança atingir o modelo.

## 1. Conheça o arquivo

Trabalhe na raiz do jogo com Node 24 e as dependências do projeto (`npm ci` se ausentes). Preserve o original fora de `public/`. Se houver apenas fotos, procure primeiro um modelo correspondente no projeto. Para fidelidade a uma versão real, peça o GLB/SKP ou vistas complementares quando fizerem falta. Explique quais partes seriam aproximações.

Use o [inspetor local](scripts/inspecionar.mjs) em modo de leitura. Substitua os nomes dos exemplos pelos arquivos do pedido.

```sh
inspetor=.agents/skills/adicionar-carro/scripts/inspecionar.mjs
node "$inspetor" renault_fluence.glb
node "$inspetor" fiat_argo.glb --pecas
node "$inspetor" palio.skp --pecas
```

O resumo mostra dimensões, triângulos, materiais e texturas. `--pecas` detalha os limites XYZ por nó e material após as transformações da cena. Identifique frente e traseira pelas lanternas, sentido vertical pelos pneus e escala pelo comprimento. Confira se placas, emblemas e aros compartilham material com outras peças.

## 2. Converta uma vez, fora do navegador

Crie `scripts/convert-<id>.mjs` e registre `convert:<id>` em `package.json`. Use um identificador curto e estável para o carro. Execute `npm run convert:<id>` e entregue o GLB pronto em `public/models/`. O build do Vite apenas copia esse diretório.

- **GLB** — reutilize `convertCar` de `scripts/convert-car.mjs`. Veja `scripts/convert-fluence.mjs` para peças cromadas compartilhadas e `scripts/convert-argo.mjs` para pneus e refletores texturizados. O conversor lê `file` na raiz e escreve o mesmo nome em `public/models/`. A entrada deve ter triângulos indexados com normais e material. Prepare atributos ausentes antes de usá-lo.
  - Defina `axes` sobre as coordenadas mundiais de origem. Em `finishes`, mapeie cada material ou retorne `null` para peças deliberadamente descartadas. Confira o efeito da remoção. No Argo, o material das placas também cobre o fundo das grades. Em `configure`, crie todos os acabamentos mapeados. Use `withTexture` com o nome original e confirme `TEXCOORD_0`.
  - Em `groupFor`, classifique o primeiro vértice transformado de cada triângulo por material e região. Separe os quatro pneus, aros, cubos e parafusos, inclusive quando vierem numa malha única. Evite levar a caixa de roda ou o emblema da carroceria junto. Ajuste `ratios` por acabamento. Preserve contornos, faróis e rodas antes de reduzir o interior. A simplificação e a oclusão já são compartilhadas.
- **SKP** — siga `scripts/convert-palio.mjs` com `openskp`, `worldPositions`, normais, UVs e `scripts/occlusion.mjs`. Refaça o mapa de grupos, materiais e texturas do arquivo recebido. Os nomes `Agrupar#...` e a textura TGA são particulares do Palio.

### Contrato do GLB publicado

| Elemento | Convenção do jogo |
| --- | --- |
| Eixos | Metros, +Y para cima, frente em −Z, traseira em +Z, esquerda em −X. Centralize a carroceria em X/Z e encoste os pneus em Y = 0. |
| Nós | `body`, `wheel_frontL`, `wheel_frontR`, `wheel_backL`, `wheel_backR`. Cada roda gira em torno do centro do pneu. `playerCar` busca grupos. Uma única primitiva no nó pode virar apenas um `Mesh` no GLTFLoader. |
| Pneus | `convertCar` calcula o pivô a partir de `tire`. O conversor SKP do Palio usa `rubber`. |
| Pintura | `paint` opaco com `COLOR_0` para a oclusão. O jogo troca esse material por `finish`. Mantenha cromados, plásticos e vidros separados. |
| Luzes | Use um material `tail` com emissão vermelha para a frenagem. `glass` recebe reflexo próprio. |

Preserve os créditos do original e confira se a descrição das alterações corresponde ao que foi feito. Para modelos com atribuição, registre autor, fonte, licença e adaptações em `public/models/<arquivo>.txt`, na garagem e no README, seguindo o Fluence.

## 3. Meça e monte o carro

```sh
inspetor=.agents/skills/adicionar-carro/scripts/inspecionar.mjs
node "$inspetor" public/models/renault_fluence.glb --validar
node "$inspetor" public/models/renault_fluence.glb --medir traseira -0.43 0.35
node "$inspetor" public/models/fiat_argo.glb --medir topo 0.43 1.52
```

`--validar` confere a estrutura dos conversores locais, o piso e os pivôs com tolerância de 1 cm. Informa o raio do pneu no espaço do GLB. `--medir` lança um raio a partir de `frente X Y`, `traseira X Y` ou `topo X Z` e lista até cinco superfícies em ordem de distância. Meça centro e bordas para obter inclinação e profundidade. As medidas antecedem a escala aplicada pelo jogo.

1. Em `src/player-cars.ts`, exporte uma fábrica que chame `playerCar(nome, '/models/arquivo.glb', raio)` e devolva `car`. Reutilize `prepare` e `drive` para carregamento sob demanda, giro, esterço e freio.
2. Prenda placas CALIX aos recessos em `node`. Separe o aerofólio opcional em `wing` e preserve o de fábrica quando fizer parte da versão. Acrescente cores de vértice brancas às peças criadas com `finish`.
3. Em `fx`, posicione sombras de contato nos pneus, neon no solo, `lamps` nas lanternas e `flare` no escape real. Confira quantidade, lado e profundidade na referência. No Fluence, a saída é única, à esquerda e rente ao para-choque. Meça de novo para cada modelo. Use `batch` só em grupos de malhas fixas compatíveis, mantendo as rodas independentes.

## 4. Registre e preserve as preferências

- Em `src/world.ts`, importe a fábrica e inclua o ID em `createPlayers()`. Esse registro define `CarId`, a inclusão na cena e a visibilidade. A função `vehicle` de `src/models.ts` cria o trânsito.
- Em `src/main.ts`, adicione o mesmo ID a `cars` (nome, edição e arquivo de créditos ou `null`), `defaults.styles` e `options.styles`. Leia `styles?.<id> ?? defaults.styles.<id>`. Use índices válidos de `paints` e `neons`. A ordem de `cars` define o ciclo das setas.
- Ao substituir um carro, migre o ID selecionado e o estilo antigo em `calix.settings`. Priorize o perfil novo se ambos existirem. Preserve as migrações de `gt34` e das opções antigas de pintura, neon e asa. Mantenha recordes, controles e física salvo pedido específico.

## 5. Comprove a integração

Amplie `tests/browser.mjs` para cobrir carregamento do novo arquivo, navegação nos dois sentidos, personalização independente, recarga, preferências antigas e largada com o modelo escolhido. Aguarde o fim de `.loading-car` e confira o nome selecionado após o carregamento. O jogo pode selecionar outro carro se o GLB falhar.

Rode `npm test`, `npm run build` e `npm run test:browser` após a integração. Para um ajuste visual, concentre a verificação nos ângulos e efeitos afetados. Confira no jogo a frente, o perfil e a traseira, com e sem acessórios, e teste freio, nitro e drift em movimento. Verifique a câmera de corrida e o enquadramento no celular. Compare com as fotos e corrija peças flutuando, duplicadas ou atravessando a lataria.

Atualize o README ao incluir um carro ou alterar a conversão. Informe o que mudou, quais testes passaram e qualquer diferença visual ainda conhecida.
