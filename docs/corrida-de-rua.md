# Discovery da Corrida de Rua

> Registro histórico do protótipo anterior. A [análise de dirigibilidade e colisões](dirigibilidade-e-colisoes.md) descreve a física e as medições atuais.

## Resultado jogável

Em **Iniciar corrida → Corrida de rua**, os quatro carros largam parados. O jogador controla os pedais e a direção em toda a malha. O GPS recalcula a rota pelas ruas e nunca altera a orientação do carro. Apenas os bots e os civis seguem trajetórias programadas. A corrida infinita mantém a aceleração automática.

O [comparativo de Need for Speed Unbound, Midnight Club LA e Forza Horizon 5](referencias-direcao.md) registra as referências e as medições anteriores. O objetivo escolhido foi uma direção arcade em que seja fácil corrigir a trajetória em alta velocidade e dosar o drift com o acelerador.

### Teste ao volante

1. Segure **W**, **↑** ou **Gás**. O carro sai do repouso quando acaba a contagem. Soltar o acelerador conserva o embalo até o carro parar. O nitro exige **Shift + acelerador**. Frear corta a propulsão.
2. Em uma reta, dê toques curtos em **A/D** ou **←/→**. Quanto maior a velocidade, menor a resposta inicial. Manter a tecla aumenta o esterço. Soltá-la preserva o rumo. A trajetória acompanha a dianteira com um pequeno atraso.
3. Para a primeira direita, experimente frear antes da esquina, entrar a cerca de 155 km/h e acelerar ao apontar para a saída. Tirar o pé também ajuda a fechar a curva.
4. Repita a prova e experimente entrar em drift quando chegar à faixa de pedestres. Acima de 92 km/h, solte o nitro e segure **Espaço + direção**. Mantenha o gás para girar mais e conservar velocidade. Alivie por um instante para reduzir a derrapagem. Reaplique para abrir a traseira. Solte a direção ao apontar para a rua transversal. Vácuo e drift recuperam nitro.
5. Se bater de frente em uma barreira, segure **S**, **↓** ou **Freio/Ré**. Após 0,25 s parado, o carro engata a ré, limitada a 42 km/h. O velocímetro mostra R. Manobre, solte o freio e acelere para avançar. Soltar a ré por si só leva o carro ao repouso.

O som do motor acompanha o uso do acelerador. A inclinação da carroceria responde à velocidade e ao volante. Em drift, a câmera antecipa levemente a direção da dianteira e a fumaça diminui ao aliviar o gás. A opção de movimento reduzido desativa a antecipação da câmera.

## Percurso e disputa

São 49 cruzamentos com 384 m entre esquinas e sete checkpoints em ordem. É possível escolher qualquer rua, perder a saída e voltar pelas próximas esquinas. Quando o alvo fica diretamente atrás, a sugestão inclui dois quarteirões extras para contornar a quadra. Os testes verificam a rota a partir de todas as esquinas, nas quatro orientações, para cada alvo.

Cada carro precisa passar pelo círculo do checkpoint. A classificação considera quantos círculos foram alcançados, a distância estimada pelas ruas até o próximo e o instante de chegada. A simulação interpola a passagem final dentro de cada passo de 1/120 s.

Os rivais ajustam a velocidade conforme a distância na prova. Errar uma saída poderia acabar ajudando o piloto, pois os bots voltavam a esperar muito já no checkpoint seguinte. Agora, após um desvio, a redução de ritmo para esperar o jogador fica limitada a 10 km/h até ele alcançar a liderança. O ajuste de ritmo diminui nos últimos 530 m e cessa a 180 m da chegada. Os bots podem terminar enquanto o jogador ainda está manobrando.

Uma colisão com outro carro corta 32% da velocidade e dá um pequeno impulso lateral. Há 0,45 s de proteção e 1,2 s contra o mesmo veículo. A mureta desconta o impacto inicial conforme o ângulo e aplica atrito proporcional à velocidade durante o contato. Isso permite acelerar e sair de raspões oblíquos. Uma batida frontal ainda pode parar o carro. A prova continua em ambos os casos.

## Experimentos

Use Node 24. Rode `npm test` para as verificações de física e navegação, `npm run test:browser` para o fluxo no Chromium e `npm run build` para a compilação. O teste de navegador verifica a largada parada, o botão Gás, o drift, a ré, a retomada com W, o minimapa, a chegada e a troca de modo. A prova até a chegada usa o piloto de teste com vários passos por quadro.

### Pedais, volante e curva de 90°

- **Largada.** Em um segundo, o carro partindo do repouso chegava a 86,8 km/h sem comandos e a 247,2 km/h só com nitro. Agora fica a 0 km/h nos dois casos. Sem trânsito e com acelerador, o tempo de 0 a 100 km/h foi 1,85 s e caiu para 1,07 s com nitro. Na reta de largada, mesmo usando nitro por dois segundos, havia um rival a menos de 50 m no quinto segundo.
- **Toque de direção.** A 200 km/h, com acelerador, um toque de 100 ms mudou o rumo em 1,53° e deslocou o carro 1,42 m no primeiro segundo. Antes eram 2,32° e 2,25 m. O centro do carro agora permanece na faixa de 3,85 m quando parte do centro dela.
- **Mesma esquina.** Partindo do centro da pista a 200 km/h, 36 m antes de um cruzamento, com direção sustentada por 91 passos (0,758 s), o resultado depende dos pedais.

| Comando durante a curva | Rotação da dianteira | Velocidade após 91 passos |
| --- | ---: | ---: |
| Acelerador | 36,8° | 223,7 km/h |
| Sem pedais | 45,6° | 182,0 km/h |
| Freio | 61,1° | 74,9 km/h |
| Drift sem acelerar | 82,2° | 142,1 km/h |
| Drift acelerando | 89,9° | 173,5 km/h |

No drift com acelerador, o carro saiu pela rua perpendicular nos dois sentidos sem raspar. Para medir a dosagem, mantivemos Espaço e direção por 93 passos e usamos o acelerador nos primeiros 42 e nos últimos 27. O ângulo entre a carroceria e a trajetória caiu de 20,5° para 15,8° durante os 0,2 s sem gás. Após 0,2 s de retomada chegou a 21,3°. O carro percorreu mais de 60 m na transversal sem bater. O mesmo uso dos pedais sem Espaço manteve a aderência.

### Provas completas

Execute `node scripts/race-discovery.mjs 20 12`. O primeiro argumento seleciona 20 sementes de trânsito por perfil. O segundo mantém cada comando por 12 passos, equivalentes a 100 ms. Cada perfil recebe o mesmo conjunto de sementes. O [piloto de teste](../scripts/street-driver.mjs) só envia comandos digitais e roda fora do jogo. Ele não desvia intencionalmente dos civis. O tempo médio exclui a contagem regressiva. A proximidade mede a fração das amostras de 0,1 s com pelo menos um rival ainda em prova a menos de 50 m em linha reta.

| Pilotagem simulada | Provas concluídas | Tempo médio | Vitórias | Batidas por prova | Rival a menos de 50 m |
| --- | ---: | ---: | ---: | ---: | ---: |
| Freio antes da curva | 20/20 | 144,2 s | 3/20 | 18,6 | 99% |
| Drift | 20/20 | 134,0 s | 18/20 | 14,1 | 98% |
| Drift com nitro na largada | 20/20 | 130,5 s | 19/20 | 8,8 | 97% |
| Drift com erro na primeira saída | 20/20 | 145,1 s | 7/20 | 12,9 | 37% |
| Drift com erro na última saída | 20/20 | 145,6 s | 0/20 | 14,1 | 87% |

Para isolar o efeito do intervalo entre comandos, repetimos as 100 provas com `node scripts/race-discovery.mjs 20 1`. Nessa rodada, o piloto pôde corrigir o volante a cada 8,3 ms. Todas as provas terminaram. O perfil com freio venceu 4 vezes em 20, o drift venceu 20, o drift com nitro venceu 20, o desvio inicial venceu 16 e o desvio final venceu 0. A recuperação do desvio inicial foi o resultado mais sensível à precisão do piloto.

A primeira rodada com comandos de 100 ms revelou um raspão de 84 s no perfil de frenagem. O carro perdia toda a tração mesmo em uma batida oblíqua. Após a correção, a mesma semente concluiu em 146,4 s e o contato mais longo nessa prova caiu para 1,8 s. Há testes separados para sair de raspões de 45° nos dois lados e para dar ré depois de uma batida frontal.

## Conclusões e limites

Os cinco perfis ficaram na meta média de dois a três minutos. O drift economizou 10,2 s em média sobre a frenagem. Gastar nitro na largada economizou outros 3,5 s e manteve um rival perto em 97% das amostras. Um erro na primeira esquina custou 11,1 s em média e ainda permitiu disputar a vitória. Um erro na última custou todas as vitórias da amostra.

Com comandos de 100 ms, a combinação de drift e nitro venceu 19 de 20 provas. O piloto de teste é muito preciso. Também foi ajustado para aliviar o acelerador na entrada com freio e terminar a derrapagem alguns graus antes do alvo no perfil de drift. Os resultados medem o conjunto dessas mudanças. Eles ainda não mostram se o drift está fácil de dosar para uma pessoa ou se a frenagem convencional merece mais vantagem.

O próximo teste com jogadores deve comparar a primeira curva com e sem drift, a retomada após uma batida e o uso simultâneo de direção, drift e gás em celulares físicos. A emulação de tela e ponteiros no Chromium cobre o funcionamento dos botões. Ainda falta validar conforto, desempenho no aparelho e a sobreposição breve que pode ocorrer entre carros em uma colisão.
