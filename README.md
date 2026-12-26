# Calixtrão’s Mother Simulator — DUB edition REMIX

Jogo de corrida em terceira pessoa para navegador, inspirado no jogo original de Windows Forms. Em **Infinita**, o carro acelera sozinho e você desvia do trânsito para marcar pontos. Em **Corrida de rua**, controle os pedais e o volante para disputar a chegada com nove rivais. Em **Quarto de milha**, troque de marcha no tempo certo contra três rivais, em uma rodovia com salto na ponte ou em uma serra cheia de curvas.

## Executar

Use Node.js 24 e npm. Rode `npm ci` e `npm run dev`, depois abra a URL local que o Vite imprimir. O jogo requer WebGL 2. Em aparelhos com desempenho limitado, selecione **Opções → Gráficos → Leve**.

## Menu principal

Quando o navegador bloqueia o áudio, o jogo mostra **JOGAR** antes da abertura. Com o som liberado ou desligado nas opções, a abertura começa sozinha.

A câmera percorre a avenida até o prédio do menu. O vento acompanha a aceleração e diminui na chegada, quando a música do menu entra, 800 ms antes do fim da animação. Ajuste o volume do vento em **Opções → Efeitos**.

O menu fica disponível ao fim da animação, que não se repete ao voltar ao menu. Com **Movimento → Reduzido** ou **Gráficos → Leve**, o jogo abre diretamente no menu.

O logotipo e os botões acompanham a perspectiva da fachada 3D. Use ↑ e ↓ para escolher uma opção, Enter para confirmar ou toque diretamente no texto. O canto inferior direito mostra a miniatura e o nome do carro selecionado na **Garagem**. Escolha a música em **Iniciar corrida**.

Em **Opções → Movimento → Reduzido** ou **Gráficos → Leve**, a fachada fica estática. Sem WebGL 2, o menu usa a capa ilustrada e permite acessar as configurações. A garagem e a corrida exigem WebGL 2.

### Imagens do menu e da corrida

O menu carrega apenas a miniatura do carro selecionado. Ao adicionar um carro ou alterar sua aparência, execute `node scripts/car-thumbnails.mjs` com o Chromium do Playwright instalado para atualizar as imagens em `public/images/cars/`.

O navegador usa as versões AVIF da capa e da paisagem do Rio quando possível. Os PNGs originais em `public/images` servem de alternativa se o navegador não aceitar AVIF ou a imagem falhar ao carregar. Para gerar os AVIFs de novo, execute na raiz do projeto com Node.js 24 e `sharp` 0.35.2 disponível localmente.

```sh
node --input-type=module <<'JS'
import sharp from 'sharp'
for (const name of ['capa', 'rio']) {
  const path = 'public/images/' + name
  await sharp(path + '.png').avif({ quality: 72 }).toFile(path + '.avif')
}
JS
```

## Corrida de rua (protótipo)

Abra **Iniciar corrida → Corrida de rua** e escolha uma música. No teclado, use ← ou → para trocar o modo e ↑ ou ↓ para escolher a faixa. O carro selecionado na garagem vale para os três modos.

Passe pelos sete checkpoints em ordem. A seta branca fica no centro do minimapa e aponta sempre para cima. O mapa gira conforme você vira o carro. Siga a linha contínua até o círculo amarelo, que marca o checkpoint atual. A linha tracejada mostra a saída e o caminho até o círculo azul-claro, que marca o checkpoint seguinte. A cor do nome sobre o teto de cada rival corresponde ao seu marcador no mapa.

- **Largada.** Os dez carros começam parados em duas colunas de cinco, com posições alternadas. Você larga em décimo, no fim da coluna da direita. Segure W ou ↑ para acelerar, ou Gás no celular. Solte para perder velocidade aos poucos. Para usar nitro, segure Shift junto com o acelerador.
- **Direção manual.** Toque em A/D ou ←/→ para corrigir a trajetória. Segure para aumentar o esterço. Solte um pouco antes de apontar para a saída. A frente termina o giro por inércia e mantém o rumo. Se perder a esquina, o mapa recalcula o caminho.
- **Curvas fechadas.** Tire o pé para fechar a trajetória ou freie antes da esquina. Para fazer drift acima de 92 km/h, solte o nitro e segure Espaço junto com a direção. Acelere para a traseira deslizar mais. Alivie o gás para diminuir o ângulo e recuperar aderência. Dê um toque no sentido contrário para alinhar mais cedo. Vácuo e drift recuperam nitro.
- **Ré.** Segure S ou ↓ até parar e continue por 0,25 s para engatar a ré. No celular, segure Freio/Ré. Quando aparecer R, vire para manobrar. Solte o freio para parar de recuar e acelere para avançar.
- **Colisões.** Um toque de lado conserva boa parte do embalo. Acertar a quina pode girar os carros e bater de frente pode parar você. A prova continua mesmo se os nove rivais já terminaram. Os recordes por pontos são exclusivos da infinita.
- **Chegada.** Ao cruzar o último checkpoint, seu tempo e sua colocação ficam registrados. Cada piloto puxa o freio de mão ao cruzar a linha. A velocidade, a direção e as batidas determinam onde o carro para. Um rival pode até empurrar quem já parou, sem mudar os tempos ou a classificação. Depois da sua manobra, a música do menu entra e a câmera mostra os carros onde pararam. Os rivais que ainda estão na pista continuam a corrida. Em **Opções → Movimento → Reduzido**, o jogo vai direto para um plano fixo.
- **Classificação.** O painel mostra posição, piloto, carro e tempo de quem já terminou. Cada rival entra na lista ao cruzar a chegada. Você pode correr de novo ou sair a qualquer momento, sem esperar pelos outros.

O Palio de manobras prata e o Palio Morde Fronha branco largam em todas as provas. Se você escolher o Fiat Palio do Kaykó, ele ocupa a vaga do Fluence e os três Palios hatch correm juntos.

Cada rival escolhe a rota e a faixa, considera o destino de quem está mudando de faixa e reduz a velocidade quando se aproxima de um carro mais lento. A simulação continua para todos, mesmo fora do campo de visão.

Veja a [análise da direção e das colisões, com referências e medições](docs/dirigibilidade-e-colisoes.md) e o [histórico do percurso e das regras da prova](docs/corrida-de-rua.md).

## Quarto de milha

Abra **Iniciar corrida → Quarto de milha**, escolha o mapa e largue. A música se ajusta na mesma tela. O carro faz as curvas sozinho. Você controla o acelerador, o freio, as marchas e a faixa. As regras abaixo valem para os dois mapas, exceto **Ponte**, que é da Dom Pedro, e as da seção [Touge de Nazaré](#touge-de-nazaré).

- **Largada.** Segure W ou ↑ na contagem, solte e segure para manter o ícone verde até o sinal. Depois, mantenha o acelerador para arrancar. Giro de menos afoga o motor, giro demais faz os pneus patinarem.
- **Marchas.** São seis, com corte em 7.000 rpm. E sobe, Q reduz e as teclas de 1 a 6 engatam a marcha direto. O conta-giros não marca o ponto ideal: um ícone no centro da tela, acima da pista, avisa. Azul é troca boa e anuncia o verde. Verde é troca perfeita: quase não corta o motor, rende nitro e dá mais 5 km/h ao longo de 1,5 s. Vermelho, acima de 6.800 rpm, é atrasada. As duas faixas apertam a cada marcha: o verde tem 450 rpm na 1ª e 150 rpm na 5ª. Sem ícone ainda é cedo, e trocar ali ou pular uma marcha deixa o carro sem força. Depois de um buraco, reduza para recuperar o giro. O jogo recusa a redução que passaria do corte.
- **Turbo.** O mostrador da direita marca a pressão, do vácuo a 30 PSI. Ela sobe com o pé no acelerador e o giro alto, e cai na hora ao soltar o pedal ou trocar de marcha. O turbo assobia enquanto enche e espirra ao descarregar. Quanto pior a troca, mais pressão se perde. Com o turbo cheio, o carro puxa mais e chega a uma velocidade final maior.
- **Motor.** Com o ícone vermelho e o pé no acelerador, a temperatura sobe no arco de fora do mostrador da direita. Depois de 2 s o ícone pisca, e com 3 s o motor funde, ou com 2,5 s no nitro. A fumaça clara no capô avisa. A sexta marcha não esquenta.
- **Faixas.** Cada toque em A/D ou ←/→ muda uma faixa. Quanto mais rápido o carro, mais demorada a mudança. O painel no alto mostra as quatro: amarelo tira velocidade, vermelho acaba com a corrida. Encostar em um rival não dá PT, mas ele pode fechar a passagem. O destroço de um rival sai da frente com a batida e custa velocidade, como um buraco.
- **Obstáculos.** O sorteio muda a cada corrida e sempre deixa uma saída. O trânsito anda a 90 km/h e bater nele é PT. Alguns carros dão seta e mudam de faixa. Buraco tira 20% da velocidade e cones tiram 12%. Na Dom Pedro, o trânsito encosta perto da ponte interditada, e a carreta atravessa a pista: passe por baixo do meio, entre as placas listradas, para ganhar nitro. O cavalo e os eixos dão PT.
- **Ponte.** No fim, o vão de 66 m exige 220 km/h na rampa. O aviso dos últimos 500 m fica verde quando a velocidade basta. Quem chega devagar cai na represa. O salto passa em câmera lenta, exceto com **Movimento → Reduzido**.
- **Chegada.** Uma cena acompanha o resultado e depende da colocação. O 1º foge da PRF, com quatro viaturas e um helicóptero. O 2º foge da PM de São Paulo, com duas viaturas. O 3º é perseguido pela Guarda Municipal de Nazaré Paulista, de charrete e a cavalo. O 4º é ultrapassado por uma idosa em um carro igual ao seu. Com **Movimento → Reduzido**, a cena fica parada.
- **Guincho.** Em caso de PT, motor fundido ou queda, o Pedrão Guincho recolhe o carro ao lado do resultado. A plataforma desce e o guincho puxa o carro, ou o braço iça o carro da represa ou do barranco. Com **Movimento → Reduzido**, a cena fica parada com o carro já embarcado.

Os três rivais usam a mesma física, encontram os mesmos obstáculos e também erram, batem e fundem o motor. O resultado mostra os tempos de todos, a parcial dos 402 m, a contagem de trocas por tipo e a velocidade máxima. Os cinco melhores tempos de cada mapa ficam no navegador, separados dos recordes da infinita. A tela de recordes mostra os três primeiros.

### Touge de Nazaré

São 3,2 km de mão dupla em uma manhã na serra, com 16 curvas e vista da represa. Da esquerda para a direita, as faixas são acostamento, contramão, mão normal e acostamento. O acostamento não tira velocidade, mas concentra os obstáculos.

- **Curvas.** Não há um limite fixo. Quanto maior a velocidade e mais fechada a curva, mais o carro abre sozinho para as faixas de fora. As curvas suaves dão para fazer de pé embaixo, as médias custam uma ou duas faixas em alta velocidade, e só as duas de 120° pedem freio. Entrar por dentro deixa mais pista para abrir.
- **Segurar o carro.** Enquanto ele escorrega, um toque para o lado de dentro segura a faixa. Aliviar o acelerador ou frear também reduz a escorregada. No celular, use o botão **Frear**.
- **Aviso.** O painel mostra a próxima curva a partir de 260 m, com o ângulo e o que a velocidade atual vai causar. Verde segura a faixa, amarelo diz quantas faixas o carro vai abrir e vermelho piscando manda frear.
- **Barranco.** Não há guard-rail. Quem abre além do acostamento cai no barranco e dá PT.
- **Contramão.** Os carros vêm de frente, com o farol aceso. Bater em um deles é PT.
- **Carro quebrado.** Fica no acostamento, com o capô aberto, o pisca-alerta ligado e um triângulo antes. Bater nele é PT. O sorteio nunca bloqueia os dois acostamentos no mesmo trecho.
- **Galho caído.** Tira 25% da velocidade. Aparece em qualquer faixa, mais na mata.

### Mapas

A Rodovia Dom Pedro tem 2,4 km e termina na represa de Nazaré Paulista. É uma versão livre da SP-065. O Touge de Nazaré é uma versão livre da SP-036. Nenhum dos dois segue as medidas reais da estrada. As texturas e os objetos são gerados por código em `src/highway.ts` e `src/touge.ts`, com as peças em comum em `src/track-kit.ts`.

Cada mapa é um item da lista em `src/maps.ts`, com comprimento, curvas e um destes dois campos:

- `jump` define a ponte: rampa, vão e pontos onde a carreta pode cruzar. A ponte e os cruzamentos precisam ficar em trechos retos.
- `touge` define a serra: aderência, relevo, trechos de mata e pontos das cenas de chegada. A estrada passa a ter mão dupla. A força que empurra o carro para fora sai da velocidade, do raio da curva e da aderência.

Cada curva em `bends` tem início, extensão em metros e ângulo em graus. A seleção, a simulação e os recordes leem essa lista, e `src/drag-layout.ts` sorteia os obstáculos de cada tipo de mapa. Um lugar diferente precisa do próprio cenário, como `buildHighway` e `buildTouge`, com a luz e a névoa do horário.

Depois de mudar a física, os obstáculos ou os rivais, rode `node scripts/drag-balance.mjs 300` e `node scripts/drag-balance.mjs 300 touge-nazare`. Cada comando simula 300 corridas por perfil. Com o Gol no sorteio dos rivais, o piloto quase perfeito venceu 82% das provas na Dom Pedro e 70% no Touge. O mediano venceu 39% e 44%, respectivamente, e quem troca mal venceu 8% em ambos os mapas.

## Garagem

No menu principal, abra **Garagem (Valdecyr's custom)**. Use ← e → ou toque nas setas para escolher entre o Renault Fluence do Naldeco, o Fiat Palio de manobras, o Fiat Palio Morde Fronha, o Fiat Palio do Kaykó, o Fiat Argo com avarias, o Hyundai HB20 roedores, o VW Golf Reels, o Hyundai Creta da tia Carla, a Fiat Palio Weekend nicotinado, o GM Cruze do pmminho e o VW Gol G2 baixo. Use **Selecionar carro** para salvar a escolha e voltar ao menu principal. **Voltar** ou **Esc** mantém o carro anterior. Para correr, escolha **Iniciar corrida** no menu principal.

Ao abrir a garagem, o carro selecionado entra pela esquerda e freia no centro da oficina. A câmera fica fixa. Ao trocar de carro, o atual espera o próximo modelo carregar, acelera para a direita e dá lugar ao novo, que entra pela esquerda. Em **Opções → Movimento → Reduzido**, a entrada e as trocas acontecem sem animação.

O Fluence, o Palio de manobras e o Golf são prata, e o Fluence tem rodas pretas. O Argo e o Creta são pretos, o HB20 é branco com teto preto e a Palio Weekend é vermelha. O Palio Morde Fronha, o Cruze e o Gol são brancos. O Palio do Kaykó é prata verde. Os onze carros compartilham potência e velocidade máxima. O Creta e o Fluence são mais pesados, os três Palios hatch entram em giro com mais facilidade e o Golf recupera aderência mais rápido. Argo e HB20 têm respostas intermediárias. As diferenças de massa e aderência foram ajustadas para o jogo.

### Modelos dos rivais

Depois de atualizar os modelos da garagem, execute `npm run convert:rivals` para gerar as versões de corrida em `public/models/rivals/`. O conversor cria dois níveis de detalhe a partir dos GLBs publicados, preserva o material da pintura e substitui texturas por cores nos vértices. Os Palios hatch compartilham a geometria do mesmo arquivo de rival, com pinturas e animações independentes. O jogo reaproveita os modelos já carregados nas próximas provas. De perto, as rodas giram independentemente. À distância, elas fazem parte da mesma malha que os acabamentos. As versões dos rivais mantêm os créditos e as licenças dos respectivos modelos abaixo.

A Corrida de rua e o Quarto de milha carregam esses arquivos. A Palio Weekend dos rivais usa uma cabine simplificada, sem os passageiros da versão jogável. A qualidade gráfica muda a distância em que os detalhes aparecem. As dimensões e a massa usadas nas colisões permanecem as do modelo da garagem.

Os conversores gravam posições, normais, cores e coordenadas de textura em blocos separados do GLB. Assim, ao enviar as cores de sombreamento à GPU, o Three.js não envia de novo os demais atributos dos vértices.

### Modelo 3D do Fluence

O Renault Fluence do Naldeco substitui o Calix GT 34. O jogo carrega a versão otimizada em `public/models/renault_fluence.glb`. Para gerá-la novamente a partir de `renault_fluence.glb` na raiz, execute `npm run convert:fluence`. O conversor ajusta a orientação e a escala, separa as rodas, simplifica as malhas, prepara os materiais e calcula o sombreamento dos vértices. As placas e os efeitos de luz são aplicados no jogo.

Modelo [Renault Fluence](https://sketchfab.com/3d-models/renault-fluence-473adbb15922457bb9fa247bc89c4cb9) de [Nieve5677](https://sketchfab.com/iori308408), adaptado sob licença [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Os créditos acompanham o modelo na pasta `public/models` e estão disponíveis na garagem.

### Modelo 3D do Palio

O arquivo original é `palio.skp`. O Palio de manobras, o Palio Morde Fronha e o Palio do Kaykó usam o mesmo `public/models/palio.glb`. Só muda a pintura da carroceria, em prata, branco e prata verde, respectivamente.

A conversão local com `npm run convert:palio` usa os nomes das peças e dos materiais desse arquivo específico. O material `Material#17` identifica os faróis em vários grupos. O grupo `Agrupar#33` tem sua própria regra para o emblema e os cromados. O conversor centraliza a carroceria, prepara os eixos das quatro rodas, converte a textura das rodas e calcula o sombreamento dos vértices. Depois de alterar o modelo, gere o GLB de novo antes de executar `npm run build`.

### Modelo 3D do Argo

O jogo carrega `public/models/fiat_argo.glb` ao selecionar o Argo. Para gerar essa versão a partir de `fiat_argo.glb` na raiz, execute `npm run convert:argo`. A conversão ajusta a escala e a orientação, separa as quatro rodas, simplifica as malhas e mantém as texturas dos pneus e dos refletores. O modelo mantém o defletor de fábrica do HGT.

Modelo [FIAT Argo](https://sketchfab.com/3d-models/fiat-argo-5fd176af97884d1eabdce909f9a854ed) de [wjmatos](https://sketchfab.com/wjmatos), adaptado sob licença [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Os créditos estão disponíveis na garagem e em `public/models/fiat_argo.txt`.

### Modelo 3D do HB20

O jogo carrega `public/models/hyundai_hb20.glb` ao selecionar o Hyundai HB20 roedores. Para recriar o modelo, coloque o original `hyundai_hb20.glb` na raiz e execute `npm run convert:hb20`. O conversor descarta as peças de outros veículos, centraliza e orienta o hatch, separa as rodas com seus cubos e parafusos, simplifica as malhas e calcula o sombreamento dos vértices. Também separa os vidros dos faróis e os refletores das luzes de freio.

A conversão aplica a carroceria branca e o teto preto. As placas CALIX são montadas no jogo. O arquivo original não tem ponteira de escape. Para posicionar o nitro, o jogo acrescenta uma saída discreta sob o lado direito do para-choque traseiro.

Modelo [Hyundai HB20](https://sketchfab.com/3d-models/hyundai-hb20-30ae986eac7b4e7d8d4980d41c189735) de [Nieve5677](https://sketchfab.com/niev), adaptado sob licença [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Os créditos estão disponíveis na garagem e em `public/models/hyundai_hb20.txt`.

### Modelo 3D do VW Golf Reels

O Golf R32 Mk4 de 2002 tem teto inteiriço, sem teto solar. Traz a inscrição vertical 「夜の走り屋」 junto à coluna direita do para-brisa, do lado do passageiro. A textura acompanha a curvatura do vidro e fica incorporada ao GLB, sem depender das fontes instaladas no aparelho. A grade dianteira mantém apenas o emblema VW. O jogo adiciona a inscrição GOLF à tampa do porta-malas, as placas CALIX e o nitro na única saída de escape, à esquerda.

Para gerar `public/models/vw_golf.glb`, execute `npm run convert:golf` com o original `vw_golf.glb` na raiz e a textura `scripts/golf-glass.png`. A conversão ajusta escala e orientação, separa as quatro rodas, simplifica as malhas, aplica a pintura prata, integra o antigo painel do teto solar à carroceria, remove as inscrições R32, fecha o recorte do escape direito e calcula o sombreamento dos vértices.

Modelo [2002 Volkswagen Golf R32 Mk4](https://sketchfab.com/3d-models/2002-volkswagen-golf-r32-mk4-57fa4f06ba3e4eb09572796a4d76f546) de [Ddiaz Design](https://sketchfab.com/ddiaz-design). O original e a adaptação do Golf estão sob a licença [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) (Atribuição-NãoComercial-CompartilhaIgual). Os créditos estão disponíveis na garagem e em `public/models/vw_golf.txt`.

### Modelo 3D do Hyundai Creta

O jogo carrega `public/models/hyundai_creta.glb` ao selecionar o Creta. O original tem 100 MB e fica fora do repositório. Para recriar o modelo, baixe no Sketchfab o GLB com texturas de 1k, salve-o como `hyundai_creta.glb` na raiz e execute `npm run convert:creta`. A conversão ajusta a escala e a orientação, separa as quatro rodas e alinha as dianteiras, que vêm esterçadas, simplifica as malhas, aplica a pintura preta, remove as placas originais e calcula o sombreamento dos vértices.

O original não tem cabine nem ponteira de escape. Por isso, os vidros são opacos e o jogo acrescenta uma saída discreta sob o lado esquerdo do para-choque para posicionar o nitro. As placas CALIX também são montadas no jogo.

Modelo [Hyundai Creta 2016](https://sketchfab.com/3d-models/hyundai-creta-2016-46b66ddb3cf846f88f7348e0daec2604) de [marcianozx](https://sketchfab.com/marcianozx), adaptado sob licença [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Os créditos estão disponíveis na garagem e em `public/models/hyundai_creta.txt`.

### Modelo 3D da Palio Weekend

O jogo carrega `public/models/palio_weekend.glb` ao selecionar a Fiat Palio Weekend nicotinado. Para recriar o modelo a partir de `palio_weekend.glb` na raiz, execute `npm run convert:weekend`. O original é uma casca única, feita para impressão 3D, sem materiais nem interior. A conversão simplifica a casca inteira e só depois a recorta pelos contornos definidos em `scripts/convert-weekend.mjs`, para que vidros, lanternas, faróis, frisos e rodas continuem encaixados. Também abre a tampa do porta-malas, cria o forro interno, aplica a pintura vermelha e calcula o sombreamento dos vértices.

O jogo monta o assoalho, os bancos, as placas CALIX e os oito passageiros: cinco no porta-malas e três no banco de trás. Eles são desenhados por código em `src/crew.ts` e balançam conforme o carro anda.

Modelo [Fiat+palio+sw_stls](https://sketchfab.com/3d-models/fiatpaliosw-stls-b5c2f8518125498d95488c6ded44d24a) de [grupogreen](https://sketchfab.com/grupogreen), adaptado sob licença [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Os créditos estão disponíveis na garagem e em `public/models/palio_weekend.txt`.

### Modelo 3D do GM Cruze do pmminho

O jogo carrega o hatch 2012 em `public/models/chevrolet_cruze.glb`. O conversor separa o hatch do sedã, ajusta a escala e a orientação, simplifica as malhas, separa as quatro rodas, aplica a pintura branca e calcula o sombreamento dos vértices. Para completar a inscrição CRUZE LTZ na traseira, o conversor copia a letra E do emblema CHEVROLET. O hatch mantém o aerofólio e a ponteira cromada à esquerda, de onde sai o nitro. O jogo monta as placas CALIX e acende as lanternas e a terceira luz de freio ao frear.

Para recriar o modelo, salve uma cópia do original `chevrolet_cruze_sedan_and_hatch.glb` como `chevrolet_cruze.glb` na raiz e execute `npm run convert:cruze`. O original de 64 MiB fica fora do repositório.

Modelo [Chevrolet Cruze Sedan And Hatch](https://sketchfab.com/3d-models/chevrolet-cruze-sedan-and-hatch-7561d16f952b4193b78a576d8611f6a3) de [Nieve5677](https://sketchfab.com/iori308408), adaptado sob licença [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Os créditos estão disponíveis na garagem e em `public/models/chevrolet_cruze.txt`.

### Modelo 3D do VW Gol G2 baixo

O Gol recebeu pintura branca e mantém as rodas de liga leve, os logotipos VW e as inscrições 16V do original. A conversão rebaixa a carroceria em 10 cm e recua as rodas para dentro dos para-lamas. O jogo aplica escala uniforme de 1,10 ao conjunto, inclusive aos rivais. Assim, o Gol mede 4,28 m de comprimento e o Palio mede 4,20 m. O conversor remove as inscrições GTI e 2000 da grade, das laterais e da tampa traseira, corrige as normais do capô e retira as placas originais. O jogo monta as placas CALIX, acende as lanternas ao frear e aplica o nitro no escape esquerdo.

A partir de 140 km/h, o assoalho solta faíscas em rajadas curtas e irregulares. O efeito é visual, funciona também com nitro e fica desativado durante saltos e com **Movimento → Reduzido**.

Para recriar o carro, use o original `1999_volkswagen_gol_2000_gti_g2.glb` salvo como `vw_gol.glb` na raiz. Execute `npm run convert:gol` para gerar `public/models/vw_gol.glb`, `npm run convert:rivals` para a versão dos rivais e `node scripts/car-thumbnails.mjs` para as miniaturas do menu.

Modelo [1999 Volkswagen Gol 2000 GTi (G2)](https://sketchfab.com/3d-models/1999-volkswagen-gol-2000-gti-g2-be772162e96746d0a4470e52dc7fbb1d) de [Ezo](https://sketchfab.com/EzoYEAHH), adaptado sob licença [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) (Atribuição-NãoComercial). Os créditos estão disponíveis na garagem e em `public/models/vw_gol.txt`.

## Controles

| Ação | Teclas |
| --- | --- |
| Navegar e ajustar | Setas |
| Confirmar ou voltar | Enter ou Esc |
| Virar | A / D ou ← / → |
| Acelerar ou frear | W / S ou ↑ / ↓ |
| Engatar a ré na corrida de rua | Segurar S ou ↓ depois de parar |
| Fazer drift | Espaço + direção |
| Usar nitro | Shift junto com o acelerador na rua, Shift nos outros modos |
| Subir ou reduzir marcha no quarto de milha | E / Q |
| Engatar a marcha direto no quarto de milha | 1 a 6 |
| Mudar uma faixa no quarto de milha | A / D ou ← / → |
| Alternar câmera | C |
| Próxima música | M |
| Pausar | Esc ou P |
| Tela cheia | F |

No celular, mantenha os botões da pista pressionados. Para usar o drift, toque na direção e no drift ao mesmo tempo. A música também pode ser trocada pela pausa.

## Pontuação da corrida infinita

- Qualquer contato com outro carro encerra a partida. Um raspão sem contato ainda rende bônus.
- Cada metro rende um ponto. O nitro dobra os pontos de distância.
- Pegue vácuo atrás de um carro, faça drift ou passe de raspão para recuperar nitro.
- Emende raspões com intervalos de até 4,5 segundos para chegar ao multiplicador de 8×.
- Cada trecho de 950 m tem um desafio que concede 500 pontos antes do multiplicador e até 40 unidades de nitro. A orla, o centro, o túnel e a ponte se repetem, com trânsito gerado durante a corrida.
- As cinco melhores pontuações, a personalização e as preferências ficam no armazenamento local do navegador.

## Efeitos sonoros

Os efeitos usam Opus em Ogg a 96 kb/s. O navegador usa os WAV originais quando não aceita Opus em Ogg ou ocorre um erro ao carregar o arquivo. Ao alterar um efeito em `public/audio`, atualize também sua versão compactada. Para gerar todos com FFmpeg e libopus, execute na raiz do projeto.

```sh
for file in public/audio/*.wav; do
  ffmpeg -y -i "$file" -c:a libopus -b:a 96k -bitexact "${file%.wav}.ogg"
done
```

Os sons exclusivos do quarto de milha são WAVs pequenos, criados por `node scripts/synth-sfx.mjs`. O jogo usa os WAVs diretamente e só os carrega ao largar nesse modo.

Use `node tests/effects.mjs` para verificar a reprodução e a recuperação de falhas no Chromium.

## Trilha sonora

O menu e a garagem têm temas independentes. Ao entrar na garagem, o tema da oficina toca em loop. Ao voltar ao menu ou abrir a seleção de músicas da corrida, o tema do menu recomeça. Apenas as quatro faixas de corrida aparecem na seleção da largada.

O projeto inclui os efeitos sonoros. **Opções → Arquivos de música** permite carregar áudio do dispositivo para testar na sessão atual. Se o navegador bloquear o som e a abertura estiver desativada, a música começa na primeira interação.

No site publicado, o Worker entrega as músicas do bucket `calixtro-musicas` do Cloudflare R2 em `/music/`. Suba os MP3 na raiz do bucket com os nomes da tabela. Na migração, copie o antigo `menu.mp3` para `garagem.mp3` e confira a cópia antes de substituir `menu.mp3`. Depois que a versão com a trilha da garagem estiver publicada, trocar arquivos no R2 dispensa uma nova publicação. O jogo consulta a lista ao abrir e o cache pode manter a faixa anterior por até uma hora.

Para usar a trilha no desenvolvimento local, coloque os arquivos com os nomes abaixo na pasta `src/music/`. Os MP3 são ignorados pelo Git. Reinicie o servidor ou execute `npm run build` após adicionar os arquivos. O Vite inclui na distribuição os arquivos encontrados nessa pasta.

| Uso | Arquivo |
| --- | --- |
| Menu principal — Jedi Mind Tricks – 151 (Instrumental) | `menu.mp3` |
| Garagem — antigo tema do menu | `garagem.mp3` |
| Eu queria mudar | `eu-queria-mudar.mp3` |
| Carro de malandro | `carro-de-malandro.mp3` |
| Estilo cachorro | `estilo-cachorro.mp3` |
| Chevette com nitro | `chevette-com-nitro.mp3` |

## Validação e distribuição

- `npm test` executa os testes de física, trânsito, pontuação, rotas, colisões e chegada.
- `node scripts/drive-measurements.mjs` mede toques de direção, ângulos de curva e três tipos de impacto.
- `node scripts/race-discovery.mjs 20 12` simula 20 provas por perfil com sementes reproduzíveis e comandos a cada 100 ms.
- `node scripts/drag-balance.mjs 300` mede vitórias, batidas e tempos do quarto de milha por perfil de piloto. Acrescente `touge-nazare` para medir o Touge.
- `npm run test:browser` inicia um servidor temporário, testa a interface em Chromium e encerra o servidor. Em uma máquina nova, instale o navegador de teste com `npx playwright install chromium`.
- `npm run build` verifica o TypeScript e cria a versão estática em `dist/`. Sirva a pasta na raiz de um site ou rode `npm run preview` para testar localmente. Abrir o HTML diretamente via file:// não inicia o jogo.

O renderizador usa Three.js. A simulação roda em passos de 1/120 s e pode ser testada sem uma GPU. A arte da capa e do horizonte foi criada com ImageGen, os efeitos com Sound e os carros da garagem foram adaptados dos modelos fornecidos. Os veículos do trânsito e cenários 3D são gerados pelo código. A gravação original não é carregada pelo jogo.
