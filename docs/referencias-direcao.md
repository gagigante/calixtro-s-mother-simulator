# Direção manual na Corrida de Rua

> Registro histórico do protótipo anterior. A [análise de dirigibilidade e colisões](dirigibilidade-e-colisoes.md) descreve a física e as medições atuais.

**Hipótese de jogo.** Tirar o pé ajuda a fechar uma curva leve. Frear antes da esquina favorece uma saída com aderência. Entrar tarde em drift permite girar mais, ao custo de velocidade e espaço para a traseira deslizar.

## Referências de gameplay

| Jogo | Comportamento documentado | Aplicação no protótipo |
| --- | --- | --- |
| Need for Speed Unbound | É possível priorizar aderência ou drift e desabilitar a entrada em drift por toque nos pedais, preservando o freio de mão. [EA](https://forums.ea.com/discussions/need-for-speed-unbound-discussion-en/under-the-hood-show-up-and-show-off/9398276/replies/9398286) e [Push Square](https://www.pushsquare.com/reviews/ps5/need-for-speed-unbound) | Manter um botão de drift. Permitir que o jogador solte e reaplique o acelerador na curva sem iniciar uma derrapagem acidental. |
| Midnight Club Los Angeles | O acelerador, o freio/ré, o freio de mão e o nitro têm comandos próprios. Há corridas com checkpoints em ordem e outras com uma única meta. [Manual de Xbox 360](https://www.videogamemanual.com/xbox360/Midnight%20Club-%20Los%20Angeles.pdf) | Separar os pedais e preservar a escolha de ruas entre checkpoints. O GPS recalcula a rota sem virar o volante. Segurar o freio permite manobrar de ré após uma batida. |
| Forza Horizon 5 | A direção padrão altera a resposta do comando e a inércia de rotação nas inversões rápidas. [Forza Support](https://support.forza.net/hc/en-us/articles/4409761195923-FH5-Wheel-Setup-and-Tuning) | Calibrar separadamente o toque curto, a curva sustentada e a troca de lado. Soltar a direção deve preservar o rumo escolhido. |

O comparativo usa documentação e análises publicadas. Os números abaixo vêm exclusivamente de simulações do protótipo.

## Medições antes do acelerador manual

Na `StreetRace` sem bots ou civis, o carro passou de 105 a 133,1 km/h em um segundo sem comandos. No mesmo intervalo, partindo do repouso, chegou a 86,8 km/h sozinho e a 247,2 km/h só com nitro. Soltar a ré a −42 km/h levou o carro a avançar a 68,3 km/h. **O jogador precisava frear para impedir a retomada.**

A 200 km/h, um toque de 100 ms na direção com acelerador mudou o rumo em 2,32° e deslocou o carro 2,25 m no primeiro segundo. Numa faixa de 3,85 m, essa correção já passa da metade da largura.

Na versão anterior do piloto de teste, cada comando foi mantido por 1, 6 ou 12 passos de 1/120 s. Cada célula representa uma corrida de até 180 s em pista vazia.

| Intervalo entre decisões | Freio | Drift |
| --- | --- | --- |
| 8,3 ms | 7/7 em 132,8 s | 7/7 em 127,9 s |
| 50 ms | 7/7 em 134,9 s | 7/7 em 138,9 s |
| 100 ms | 5/7 em 180 s | 1/7 em 180 s |

O piloto tolerava apenas 0,63° de erro na curva. Um toque longo podia ultrapassar o alvo e provocar correções sucessivas. A sensibilidade observada inclui essa limitação do piloto. A sensação ao volante ainda precisa ser avaliada com pessoas.

## Depois do ajuste

Repetimos a experiência com o [piloto atualizado](../scripts/street-driver.mjs) e a nova direção. O piloto agora tira o pé na curva com freio e pode soltar o drift antes de terminar o giro. Nos seis cenários ele atingiu todos os checkpoints.

| Intervalo entre decisões | Freio | Drift |
| --- | ---: | ---: |
| 8,3 ms | 136,0 s | 127,6 s |
| 50 ms | 136,4 s | 127,7 s |
| 100 ms | 136,2 s | 128,0 s |

O teste de 100 ms também está em [tests/street.test.mjs](../tests/street.test.mjs). Para separar o efeito do volante do efeito do piloto, o teste do toque curto usa uma sequência fixa de comandos. A 200 km/h, o deslocamento em um segundo caiu de 2,25 m para 1,42 m.

## Como avaliar o ajuste

1. **Pedais.** Partir do zero, testar nitro sozinho, acelerar e soltar. Verificar que só há propulsão para a frente com o acelerador e que o carro para ao soltar a ré. Comparar o tempo de 0 a 100 km/h com o dos três rivais.
2. **Esquina.** Começar no centro da pista a 200 km/h, a 36 m do cruzamento `node(2, 5)`, rumo norte. Virar para cada lado por 91 passos. A versão inicial girou 46,4° acelerando, 49,8° sem pedais, 59,6° freando e 89,9° com drift e acelerador. Medir também se o carro consegue percorrer os próximos 60 m na transversal sem raspar e a que velocidade. Girar a carroceria por si só não garante uma boa saída.
3. **Controle fino.** Repetir toques de 80 a 120 ms nas retas e inverter a direção depois de desviar de um civil. Observar quantas correções são necessárias para estabilizar o carro. Repetir no celular mantendo o acelerador pressionado.
4. **Prova completa.** Comparar os dois estilos nas mesmas sementes, com trânsito e rivais. Conferir a meta de 2 a 3 minutos, a disputa após o uso de nitro e a penalidade por errar uma saída. Consultar os resultados da versão jogável no [discovery da corrida](corrida-de-rua.md).
