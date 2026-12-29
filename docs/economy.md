# Geo Notebook — economia de jogos

Projeto de Rodrigo Lopes (Softdown / Softload). [Licença](../LICENSE.md).
Incremento de 29/12/2026 a partir da main
`3119be880e08fd92b29a54c8167894bd8ad1fea8`.

## Arquitetura

Módulo original `src/economy.mjs`, independente do jogo, da GPU, de
modelos de IA, de rede, de serviços pagos e de bibliotecas externas.
O núcleo usa BigInt para moeda e quantidades e reutiliza a aritmética
racional do Geo Notebook para razões, pisos e médias. Registro no
contrato JSON v1. O agente fornece regras, preços e hipóteses; o módulo
executa cálculos e confere a identidade contábil. Não estima demanda
sozinho, não modifica os jogos existentes e não representa contabilidade
fiscal/financeira real.

Todos os valores monetários são strings de inteiros na menor unidade
da moeda (por exemplo, 350 centavos de moeda fictícia = 3,50 moedas).
Quantidades também são strings inteiras; campos como dias e limites
de saída são números JSON inteiros. Entrada de inteiros monetários e
quantidades: até 24 dígitos, não negativos salvo campos de caixa e
restrições autorizadas. Não há ponto flutuante para moeda. Razões são
strings "n" ou "n/d", cada componente até 24 dígitos, denominador
positivo; não use decimal "0.75", use "3/4". Os números de desempenho
(tempo de parede em ms) são medições aproximadas, não fazem parte da
aritmética monetária.

```js
import {verify} from './src/verify.mjs'
const report = verify({version:1,op:'economyBreakEven',args:[{
  fixedCost:'25000',price:'350',unitCost:'45',capacity:'96'
}]})
```

## 1. Livro-caixa FIFO — economyLedger

Entrada (objeto único em args):
```json
{
  "initialCash":"10000",
  "cashPolicy":"strict",
  "openingStock":[{"sku":"snack","quantity":"2","unitCost":"100"}],
  "transactions":[
    {"kind":"purchase","sku":"snack","quantity":"3","unitPrice":"200"},
    {"kind":"sale","sku":"snack","quantity":"3","unitPrice":"400"},
    {"kind":"expense","amount":"50"}
  ],
  "includeHistory":true
}
```

Aceita até 1.024 lotes iniciais e 10.000 transações por chamada.
Tipos: purchase (compra e entrada de estoque), sale (venda e saída
FIFO), income (receita de serviço ou outra receita em caixa), expense
(despesa). SKU é identificador ASCII; não se permite vender mais que
o estoque. A política strict bloqueia saldo negativo, retornando
insufficient_cash e ação; allowNegative registra necessidade de
financiamento sem efetuar empréstimos ou cobrar juros.

Resultado: caixa, valor de estoque, receita, custo da mercadoria
vendida, despesas, compras, lucro bruto, lucro, variação líquida de
caixa, caixa mínimo, necessidade de financiamento, estoque por lote
e histórico opcional. A compra de estoque não reduz lucro imediatamente:
no exemplo, lucro = 750 unidades, mas caixa aumenta somente 550
por causa de estoque adicional. O núcleo verifica:

```text
caixa final + valor final de estoque = ativos iniciais + lucro
identity = 0
```

A identidade não contempla empréstimos externos, retiradas de capital,
tributos, depreciação, contas a prazo ou múltiplas carteiras de jogadores.
Esses componentes podem ser extensões posteriores.

## 2. Ponto de equilíbrio — economyBreakEven

Campos fixedCost, price, unitCost, capacity. Margem de contribuição =
preço - custo unitário. Ponto de equilíbrio = teto(custo fixo/margem
positiva) em unidades inteiras. Se margem <= 0 e custo fixo > 0, não
existe volume de equilíbrio (null). Se custos fixos são zero, vender
zero unidades empata a operação, mesmo que vendas adicionais causem
prejuízo. Retorna volume, viabilidade dentro da capacidade, lucro
na capacidade e melhor lucro possível no intervalo [0,capacity].

## 3. Simulação diária — economySimulate

Entrada:
```json
{
 "scenario":{
  "initialCash":"50000","fixedDailyCost":"25000","days":30,
  "demandFactors":["1","1","1","1","1","6/5","6/5"],
  "services":[
   {"id":"hour","price":"350","unitCost":"45","capacity":"96",
    "demand":{"referencePrice":"350","unitsAtReference":"100","sensitivity":"1/5"}}
  ],
  "goods":[
   {"id":"snack","price":"250","unitCost":"125","initialStock":"0","restockTarget":"35",
    "demand":{"referencePrice":"250","unitsAtReference":"34","sensitivity":"1/25"}}
  ]
 },
 "stressFactor":"1",
 "includeDaily":true
}
```

Até 3.650 dias, 32 serviços e 32 mercadorias, IDs únicos, 1–366 fatores
diários repetidos ciclicamente. Exemplo: cinco dias normais e dois
dias com fator 6/5. Para cada item e dia:

- Demanda = floor(max(0, demanda de referência + (preço de referência
  - preço) × sensibilidade) × fator diário × fator de stress).
- Sensibilidade em unidades procuradas por menor unidade monetária;
  é parâmetro hipotético explícito, nunca inferido a partir do jogo.
- Serviço vende no máximo a capacidade. Mercadoria compra a quantidade
  necessária para completar restockTarget no começo do dia (não
  descarta estoque superior à meta), vende até a disponibilidade e
  mantém estoque restante. Custo de fornecedor constante no cenário.
- Custo fixo, reposição e custos variáveis dos serviços são debitados
  antes de receber toda a receita do dia. O caixa mínimo é conservador
  nessa ordem simplificada; uma loja real pode ter ordem intradiária
  diferente. A simulação não para a operação por falta de dinheiro:
  sinaliza o déficit e a capitalização mínima necessária, assumindo que
  o cenário poderia ser financiado. Não simula concessão de crédito.
- Lucro = receita - custo de vendas (inclusive variável de serviços)
  - despesas fixas. Compras de estoque afetam caixa; consumo afeta lucro.
- A identidade contábil deve resultar 0.

Retorna detalhes por item com procura, vendas, pedidos perdidos,
receita, custo, margem, saldo de estoque, reposições e histórico diário
opcional. Fulfillment = unidades vendidas/procuradas, null sem demanda.
Na agregação, uma unidade de serviço tem o mesmo peso de uma unidade
de mercadoria; não representa receita nem satisfação individual.
Não presume que comprando lanche o jogador use uma hora adicional, nem
que produtos sejam substitutos. A demanda entre itens é independente.

## 4. Busca de preços e custos — economySweep

Objeto com scenario, axes, stressFactors, constraints, topLimit e
includeCases. Cada eixo contém id (item), field e values (strings de
inteiros), e pode variar preço (price), custo unitário (unitCost),
capacidade de serviço (capacity) ou estoque alvo de mercadoria
(restockTarget). Custo fixo diário é o eixo id="*", field="fixedDailyCost".
Mudanças de custo reavaliam o estoque inicial da hipótese; use o FIFO
do ledger para lotes históricos efetivos. Valores por eixo não podem
se repetir. Até 8 eixos, 200 valores por eixo, 50.000 combinações,
12 fatores de stress e orçamento total de 8 milhões de item-dias por
stress avaliados. includeCases=true retorna todos os resumos para
até 20.000 combinações. topLimit de 1 a 100.

```json
{
 "axes":[
  {"id":"hour","field":"price","values":["300","350","400"]},
  {"id":"snack","field":"price","values":["200","250","300"]},
  {"id":"*","field":"fixedDailyCost","values":["24000","25000"]}
 ],
 "stressFactors":["7/10","1","13/10"],
 "constraints":{"minCash":"0","minProfit":"0","minSoldUnits":"1","minFulfillment":"3/4"},
 "topLimit":10,"includeCases":true
}
```

Inclua o scenario de economySimulate no objeto acima. A busca testa
o produto cartesiano, sempre na ordem dos eixos/valores fornecidos.
Para uma combinação ser viável, todas as restrições são satisfeitas
em **todos os fatores de stress**, incluindo caixa mínimo intradiário,
lucro, unidades vendidas totais e atendimento agregado em cada
simulação. Sem demanda, uma restrição de atendimento positiva falha.
Um cenário sem demanda tem fulfillment null, nunca 100%.
Retorna contagem de viáveis, positivos em todos os stress (lucro
estritamente > 0), que precisam de capital e falhas de restrição
(podem se sobrepor). Se não houver viáveis, best é null.

Ordenação: maximiza lucro no pior stress; em empate, maior média
aritmética de lucro nos stress (pesos iguais, **não** probabilidades
calibradas); depois menor número de enumeração. Os preços sugeridos
são ótimos **apenas na grade declarada**, para as hipóteses de
demanda, capacidade e custos. Não é um equilíbrio universal nem
garantia de diversão ou retenção. Reduzir custo ou aumentar capacidade
sem modelar qualidade/investimento pode produzir recomendações
artificiais; o projetista fornece essas restrições.

## 5. Campanha sintética para uma lan house

```sh
# Resumo e 10 melhores combinações
node examples/economy-report.mjs > economy-summary.json
# Todas as 10.000 combinações e seus três cenários de demanda
node examples/economy-report.mjs --all > economy-cases.json
```

[Relatório reproduzível](economy-report.json).
Exemplo inventado, em moeda fictícia: 96 sessões por dia (p.ex. 8
computadores por 12 horas), lanches e bebidas; 30 dias; caixa inicial
500,00 moedas; despesa diária fixa 250,00. Três fatores de stress:
70%, 100%, 130% da demanda modelada. Atendimento agregado mínimo 75%,
lucro não negativo e caixa mínimo não negativo para todos os stress.
40 preços de sessão × 25 de lanche × 10 de bebida = 10.000 combinações,
30.000 simulações e 900.000 dias simulados (2,7 milhões de item-dias).
Nenhuma GPU participou; o processo Node executa em CPU.

Resultado observado nesta máquina de execução (AMD EPYC 9V74,
Node v24.24.0):

- 10.000 combinações; 30.000 simulações em 586,116 ms na saída compacta
  (tempo de parede da operação verify, não inclui serialização final).
- 5.415 combinações viáveis, 7.246 estritamente lucrativas em todos os
  stress, 2.423 precisam de capital extra sob pelo menos um stress.
  Restrições não são classes mutuamente exclusivas.
- Melhor na grade: sessão 4,50, lanche 3,80, bebida 2,10 moedas.
  Lucro nos 30 dias: 1.976,60 (stress 70%), 6.029,80 (100%),
  8.011,50 (130%). Caixa mínimo no pior caso 139,05 moedas;
  atendimento mínimo 805/914 (~88,1%).
- Preços iniciais 3,50 / 2,50 / 1,60: lucro de 640,70 no stress
  de 70%, 3.253,80 no normal e 3.316,50 no de 130%. O atendimento
  no stress alto é 115/158 (~72,8%): não passa a restrição de 75%.
  A combinação vencedora aumenta lucro de pior caso sob as hipóteses.

Preço, custo, capacidade e demanda do exemplo **não foram retirados
do Lan House Simulator**. Antes de sugerir alterações no jogo, importar
tabelas e eventos reais (ocupação, renda dos clientes, compras,
reposição, upgrades), ajustar a curva de demanda e testar efeitos em
progressão/diversão. O módulo não precisa de GPU; resultados de tempo
são específicos à carga e ao ambiente, não benchmark da VPS do titular.

## Verificação

```sh
node --test test/economy.test.mjs
node --test
```

Conceitos usados diretamente: aritmética inteira, lote FIFO,
conservação contábil, ponto de equilíbrio (custo fixo dividido pela
contribuição), função linear de demanda e enumeração de grade. São
conceitos e fórmulas elementares; código original, nenhuma implementação
externa copiada. Verificação exata da aritmética não comprova que
a hipótese de demanda represente jogadores reais.

### Validação final e exportação completa

A execução com `--all` manteve o mesmo melhor caso (6490), ranking e
contagem de viáveis, gerou 10.000 resumos com IDs únicos e três resultados
de stress cada, 13.915.669 bytes. Tempo da operação: 775,430 ms;
tempo de parede total do comando com serialização e escrita: 1,209 s
(shell time). A exportação completa não é versionada para evitar
inchar Git; reproduza com o comando acima.

O verificador original independente `examples/verify-economy-report.py`
(Python 3, biblioteca padrão Fraction) recalcula cada cenário sem
importar o núcleo JavaScript, valida a identidade contábil, todos os
30.000 resultados, restrições, contagens e ranking:

```sh
python3 examples/verify-economy-report.py economy-cases.json
```

Resultado observado: verified=true, caseCount=10000,
simulationCount=30000, feasibleCount=5415, bestCaseId=6490,
tempo total 4,179 s. Uma cópia com lucro arbitrariamente alterado no
primeiro resultado de stress foi rejeitada com stress mismatch 1.
O verificador se destina à exportação completa válida, não é validador
geral de inputs não confiáveis. O resumo Git foi também recalculado
exatamente pelo contrato JavaScript.

Suíte final: 12 novos testes, **422/422 aprovados**, nenhuma falha,
nenhum skip. Base 410 testes. Cobertura de FIFO, caixa insuficiente,
estoque insuficiente, quantias maiores que o inteiro seguro JS,
equilíbrio, capacidade, demanda racional, zero demanda, comparação
de grade com simulações individuais, restrições robustas, ausência
de vencedor e domínios inválidos.
