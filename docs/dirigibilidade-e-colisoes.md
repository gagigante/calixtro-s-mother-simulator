# Dirigibilidade e colisões

A **Corrida de rua** continua após qualquer colisão. Na **Infinita**, qualquer contato com outro veículo encerra a partida. Passar perto sem tocar ainda rende o bônus de raspão. A mureta mantém a penalidade própria de cada modo.

## Como sentir a diferença

1. **Reta.** Na rua, segure W. Dê um toque curto em A ou D e solte. Observe a frente continuar o giro por um instante. Experimente inverter a direção antes de a carroceria assentar.
2. **Curva com aderência.** Freie antes da primeira direita, entre perto de 150 km/h, solte o freio e acelere ao enxergar a saída. Compare com entrar de pé embaixo. A trajetória abre mais com o acelerador pressionado.
3. **Drift.** A 200 km/h, comece perto da faixa de pedestres. Segure direção, Espaço e gás. Alivie o gás para diminuir o ângulo e reacelere para abrir a traseira. Solte a direção e o Espaço um pouco antes de alinhar com a saída. Para encurtar a correção, dê um toque na direção contrária. Acima de 230 km/h, antecipe a entrada em alguns metros.
4. **Garagem.** Repita a curva com Palio e Golf. O Palio entra em rotação mais cedo e abre mais a traseira. O Golf recupera aderência mais depressa. O Fluence, mais pesado, resiste melhor a um empurrão. Argo e HB20 ficam entre esses extremos.
5. **Contato.** Compare encostar na porta durante a ultrapassagem, pegar a quina e acertar o meio da traseira. Veja o que acontece com o carro atingido. Se a frente ficar contra uma barreira, segure S até engatar a ré e manobre.

## O que veio de cada referência

A pesquisa usa manuais, guias, uma entrevista com a equipe e análises publicadas. Todas as medidas abaixo são deste projeto. As referências orientam decisões de jogo e não fornecem os coeficientes da simulação.

### Midnight Club 3 – DUB Edition

O [manual de PS2, páginas 8 a 11](https://www.videogamemanual.com/PS2/Midnight%20Club%203-%20DUB%20Edition%20%28USA%29.pdf) separa a tendência a derrapar, a tração e a tendência a sair de frente. Também descreve como combinar o freio de mão e a direção para dobrar esquinas. A [análise da época no CHUD](https://www.chud.com/2499/mcp-review-midnight-club-3-dub-edition/) relata o efeito de acertar um veículo atravessado e a possibilidade de ele girar na frente dos rivais.

**Aplicação.** A entrada depende do comando e da velocidade. O tempo com o volante virado e a aderência controlam o desenvolvimento da derrapagem. Uma colisão pode colocar um terceiro carro em risco. Para manter o ritmo da prova, a rotação do jogador é limitada e o volante continua disponível. Os poderes especiais e a substituição de veículos avariados ficam fora da dinâmica.

### Need for Speed – Most Wanted (2005)

A escolha desse episódio aproxima a comparação da época de Midnight Club 3. O [guia de pilotagem, seções Steering & Handling e Pursuit](https://needforspeed.sk/download/nfsmw/guide/racingguide.pdf#page=4) associa a derrapagem à inércia, descreve a correção com alívio do acelerador e contravolante e distingue o efeito de empurrar a traseira. O [guia oficial da Prima, capítulo Racing 101](https://ogxbox.co.uk/media/com_eshop/attachments/Need_For_Speed_Most_Wanted_Stratgy_Guide_Book.pdf#page=6) diferencia a frenagem antes da curva da frenagem mantida até a entrada.

**Aplicação.** Um toque em alta velocidade precisa acertar uma brecha no trânsito. Segurar a mesma tecla precisa permitir fechar a curva. O freio transfere carga para a frente e o gás sustenta o drift. Um empurrão perto do eixo traseiro induz giro diferente de uma pancada no centro da porta. O jogador pode intervir antes de o carro voltar a se alinhar.

### Forza Horizon (2012)

[Dan Greenawalt explicou à Digital Spy](https://www.digitalspy.com/videogames/a386456/forza-horizon-interview-turn-10-on-the-festival-inspired-racer/) que o primeiro Horizon partiu da física de Motorsport e aplicou assistências para tornar a condução acessível. A [análise do lançamento para Xbox 360](https://worthplaying.com/article/2012/10/24/reviews/87327-xbox-360-review-forza-horizon/) descreve a perda de velocidade recuperável após contato e a ausência de perda permanente de desempenho.

**Aplicação.** O volante, a rotação da carroceria e o deslocamento lateral levam tempos diferentes para responder. A assistência limita oscilações nas trocas rápidas e acelera a recuperação com contravolante. A câmera acompanha a trajetória, a carroceria inclina e as rodas continuam no chão. O GPS nunca corrige o rumo. O contato custa espaço e tempo, sem avaria permanente.

## Diagnóstico e decisões de implementação

| Situação | Antes | Agora |
| --- | --- | --- |
| Soltar ou inverter a direção | O esterço zerava no mesmo passo e a frente parava de girar imediatamente. | Volante progressivo, velocidade angular com inércia, retorno amortecido e contravolante. |
| Drift na rua | A carroceria buscava dois ângulos quase fixos, conforme o gás. | O ângulo evolui com velocidade, giro, carga dianteira, aderência e tempo de comando. Deslizar mais dissipa mais velocidade. |
| Desvio na Infinita | A tecla definia diretamente uma velocidade lateral alvo. | O volante acumula esterço e os pneus levam tempo para assumir o movimento. A pista continua guiando o avanço automático. |
| Batida na rua | Qualquer toque cortava 32% da velocidade e podia empurrar 13 m/s para o lado. O civil não reagia. | O ponto de contato, a velocidade relativa e a massa determinam a resposta de ambos. A sequência pode atingir outros veículos. |
| Contato prolongado | Uma janela geral de proteção ignorava outros carros. | A separação continua em cada passo. Só a contagem e o efeito sonoro do mesmo par têm intervalo de 0,6 s após o último contato. |
| Carro sumindo | A cena escondia carros 3 m atrás do piloto, com a câmera ainda mais atrás. O rival sumia ao cruzar a chegada. | A câmera determina o que está no quadro perto do jogador. Quem termina segue em frente e volta à sua mão de direção. |

### Volante e aderência

A simulação roda a 120 Hz. O [controle compartilhado](../src/simulation.ts) filtra o esterço e estima a carga pela aceleração longitudinal. Na [rua](../src/street.ts), a resposta cresce com o ângulo do volante, perde sensibilidade em alta e inverte na ré. O carro conserva o rumo escolhido após o giro residual. O drift entra acima de 92 km/h e sai ao cair para 89 km/h ou menos. A pequena diferença evita oscilar entre os dois estados. Nitro e drift continuam mutuamente exclusivos.

Os onze carros da garagem mantêm a curva de potência e os limites de velocidade. O Palio de manobras, o Palio Morde Fronha e o Palio do Kaykó têm o mesmo perfil físico. O comprimento de colisão acompanha os modelos publicados, incluindo as escalas de 1,06 dos três Palios hatch, de 1,04 da Palio Weekend e de 1,10 do Gol G2. A largura útil exclui os retrovisores. Massa, resposta e aderência são valores relativos de jogabilidade. Os [perfis](../src/contact.ts) não representam especificações de fábrica.

### Colisões

A detecção projeta duas carrocerias orientadas nos eixos de ambas e arredonda as quinas. Em contatos rápidos com sobreposição, estima o instante de entrada dentro do passo para distinguir a quina da porta. O cálculo inclui o movimento lateral e a rotação no ponto atingido.

A velocidade de aproximação perpendicular à superfície determina a pancada. O atrito paralelo tem limite, preservando boa parte do embalo numa raspada. A massa divide a reação entre os veículos. A distância do ponto de aplicação até o centro determina o giro. A simulação corrige a sobreposição mesmo quando os carros já se afastam, sem gerar uma nova pancada nesse caso.

Civis e rivais guardam os deslocamentos e impulsos enquanto retomam a rota. Uma grade espacial de células de 24 m limita as consultas de trânsito para contatos e decisões dos rivais. Cada rival escolhe a faixa e a rota a cada 100 ms. As decisões são distribuídas entre os passos de física. Se dois carros pararem frente a frente, o civil tenta liberar a faixa. A [cena](../src/street-scene.ts) preserva a identidade dos carros próximos. Som, faíscas e reação de câmera acompanham a intensidade e o lado do impacto. Movimento reduzido desativa o tranco de câmera e as partículas de impacto.

## Medições reproduzíveis

Use Node 24 e execute `node scripts/drive-measurements.mjs`. O [ensaio](../scripts/drive-measurements.mjs) usa comandos fixos, sem o piloto das provas completas. A comparação foi repetida na versão anterior desta área de trabalho.

### Mesma entrada, cinco formas de virar

Fluence a 200 km/h, centro da rua, a 36 m do cruzamento em (2, 5), direção à direita por 91 passos, cerca de 0,76 s. **Giro** é quanto a frente virou desde o início. **Deslizamento** é o ângulo entre a frente e a trajetória naquele instante.

| Comando | Giro anterior | Giro atual | Deslizamento anterior | Deslizamento atual | Velocidade atual |
| --- | ---: | ---: | ---: | ---: | ---: |
| Gás | 36,8° | 32,7° | 4,3° | 6,5° | 214,1 km/h |
| Sem pedais | 45,6° | 38,4° | 3,6° | 6,9° | 182,0 km/h |
| Freio | 61,1° | 55,4° | 1,7° | 6,7° | 74,9 km/h |
| Drift sem gás | 82,2° | 78,8° | 14,9° | 14,9° | 143,3 km/h |
| Drift com gás | 89,9° | 87,1° | 22,3° | 27,9° | 170,8 km/h |

O giro continua por um instante após soltar a tecla. Com gás e drift, soltando após 88 passos, o Fluence termina o giro a cerca de 90,4° e percorre mais de 60 m na transversal sem raspar, para os dois lados. Em outro ensaio, após 0,6 s de drift, 125 ms de contravolante reduziram o deslizamento do Fluence para cerca de 3°. Só soltar a direção deixou cerca de 11°.

Em reta a 200 km/h, o toque de 100 ms com gás passou de 1,42 m para 1,07 m de deslocamento lateral no primeiro segundo. Antes, o giro inteiro de 1,53° acontecia até soltar a tecla. Agora são 0,40° ao soltar e 1,28° após assentar.

### Mesmo SUV, três impactos

O Fluence desacelera livremente até cerca de 200 km/h. O SUV vem a 76 km/h. A tabela mostra as velocidades longitudinais imediatamente após o primeiro passo de contato. O valor negativo significa recuo temporário em relação ao sentido do SUV.

| Contato | Fluence antes da revisão | Fluence agora | SUV agora | Impulso lateral no Fluence |
| --- | ---: | ---: | ---: | ---: |
| Quina, centros separados 1,80 m lateralmente | 136,2 km/h | 176,9 km/h | 95,6 km/h | 8,3 m/s para a esquerda |
| Traseira centralizada | 136,2 km/h | 122,9 km/h | 141,5 km/h | 0 m/s |
| Frontal centralizada | 135,9 km/h | 28,1 km/h | −28,0 km/h | 0 m/s |

A quina permite continuar a ultrapassagem, com uma correção de volante. A traseira transfere velocidade ao veículo da frente. Uma frontal ainda pode parar o jogador nos passos seguintes. O limite de recuo e os amortecimentos priorizam recuperação e controle.

### Provas com trânsito e dez competidores

`node scripts/race-discovery.mjs 20 12` usa as mesmas 20 sementes por estilo. Cada decisão do [piloto de teste](../scripts/street-driver.mjs) vale 100 ms. O tempo exclui a contagem regressiva. A última coluna registra o maior intervalo contínuo abaixo de 30 km/h após os três segundos iniciais.

| Perfil | Conclusões | Tempo médio | Vitórias | Batidas por prova | Maior intervalo lento |
| --- | ---: | ---: | ---: | ---: | ---: |
| Freio | 20/20 | 146,6 s | 7 | 23,4 | 2,90 s |
| Drift | 20/20 | 138,8 s | 9 | 17,6 | 2,55 s |
| Drift e nitro na largada | 20/20 | 137,3 s | 7 | 14,6 | 2,77 s |
| Erro na primeira saída | 20/20 | 148,0 s | 0 | 11,4 | 2,23 s |
| Erro na última saída | 20/20 | 151,0 s | 0 | 17,9 | 2,55 s |

Nas provas com freio, drift e nitro, pelo menos um rival ainda em prova estava a menos de 50 m do jogador em 100%, 99% e 98% das amostras, respectivamente. Com os mesmos 20 padrões de trânsito e sem comandos do jogador, os nove rivais passaram pelos sete checkpoints nas 20 provas.

O piloto antecipa o giro residual, reencontra o acelerador após uma pancada e não tenta desviar dos civis. A contagem de batidas mudou por causa da proteção por par e da geometria. Compare a saída de curva e as perdas de velocidade pelos ensaios controlados. As provas completas medem o conjunto de física, trânsito e piloto.

### Custo do grid

O protótipo inicial tinha três rivais. A versão medida com nove rivais usava sete carros da garagem e dois genéricos. O Cruze ocupou uma das vagas genéricas. Com a chegada do Gol G2, os nove rivais usam carros da garagem, todos com dois níveis de detalhe.

Em uma medição local com Node 24, alternei as duas versões nas oito primeiras sementes de drift, após uma prova de aquecimento. Medi o tempo de simulação de cada bloco de 12 passos, dividido por 12. Na execução isolada, a mediana passou de 27,8 para 26,6 µs por passo e o percentil 95 passou de 32,7 para 32,3 µs. Em outra execução com os testes de navegador em paralelo, a mediana passou de 34,2 para 33,1 µs por passo e o percentil 95 subiu de 63,8 para 64,6 µs. Esses tempos variam com a carga da máquina.

Na largada com o Fluence, em 1280 × 720 e qualidade intermediária, o contador do Three.js registrou 397 chamadas de desenho e 166.321 triângulos por quadro. O protótipo anterior registrava 516 chamadas e 152.282 triângulos. A versão atual inclui também as otimizações de cenário e materiais incorporadas da branch principal. A medição no Chromium com renderização por software não estima a taxa de quadros de um celular físico.

### Limites da validação

Os [testes de contato](../tests/contact.test.mjs) e de [direção](../tests/street.test.mjs) cobrem a recuperação, a ré, pancadas em cadeia, contravolante e os onze carros da garagem. O [teste no Chromium](../tests/browser.mjs) verifica também os mesmos veículos a 3,2 m e 5,5 m atrás do jogador, a chegada e a troca de modo. A simulação de colisão é plana e os rivais retomam trajetórias programadas. O ensaio em tela vertical usa emulação. O conforto em aparelhos físicos e a preferência de jogadores ainda exigem teste humano.
