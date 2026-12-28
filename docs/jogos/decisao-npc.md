# Motor de decisão de NPC — primeira etapa

Geo Notebook · Rodrigo Lopes (Softdown / Softload)
27/12/2026 (Brasília). Base Git: 47e7ca37341428b4be67d1fb09d8c77845998f94.

**Atualização de 28/12/2026:** o contrato e a política permanecem; o
comparador de custos foi substituído pelo [seletor matemático automático
com workers determinísticos](npc-selector.md). As medições e os exemplos
abaixo da primeira etapa são históricos (não representam o seletor atual).

## Decisão de arquitetura antes da implementação

O titular autorizou iniciar o motor de decisão para visitantes e NPCs usando
o núcleo matemático do Geo Notebook. Manter ECMAScript/BigInt sem dependências.
Separar leitura e validação de mundo, política de objetivos, comparação
matemática de custos, busca de trajetórias e simulação de exemplo.

Primeiro recorte: um grafo 2D dirigido, até 32 nós, 160 arestas e 32 destinos,
com cruzamentos, ruas fechadas, trânsito e filas. Um visitante possui
necessidades (food, drink, fun), orçamento, intenção opcional e pesos de
custo. A intenção explícita determina a classe de destino; sem ela, priorizar
a necessidade positiva mais alta entre destinos abertos, alcançáveis e
com preço dentro do orçamento. Em caso de empate de prioridade, minimizar
custo total e usar identificador estável para desempate comprovado.

Custo de caminho = pesoDistância * soma de comprimentos euclidianos +
pesoEspera * (trânsito acumulado + fila) + pesoPreço * preço.
Os pesos convertem unidades distintas para uma única unidade de custo.
Cada parcela é não negativa. A busca de Dijkstra pode comparar custos
exatamente porque são somas de raízes de racionais não negativos
(incluindo o quadrado do custo racional). Usar o comparador de somas de raízes, com certificado adaptativo por momentos quando a
aproximação diádica inicial for inconclusiva. Se nenhuma estratégia
certificar uma comparação necessária, devolver estado inconclusivo,
sem supor empate ou escolher rota mais curta.

A política de necessidades é uma proposta de jogo, passível de configuração
posterior. O módulo decide uma ação com o estado informado; o simulador
de exemplo se encarrega de atualizar posição, necessidades, orçamento e
fila. Colisões físicas, capacidade de ruas, temporização real e
aprendizado de NPC ficam fora do primeiro incremento.

## API implementada

A operação foi adicionada ao contrato JSON v1, preservando as demais.
Usar `verify({version:1,op:'decideNpc',args:[world,npc,maxBits]})`.
Inputs usam strings racionais do núcleo (inteiros ou frações até
128 dígitos por componente), IDs ASCII alfanuméricos com hífen/sublinhado
até 48 caracteres, identificadores únicos no seu conjunto, e lista de
arestas dirigidas sem pares duplicados nem autoarestas. Não é necessário
enviar as duas direções se a rua for mão única.

| Estrutura | Campos |
| --- | --- |
| world | nodes, edges, facilities |
| node | id, point (duas coordenadas racionais) |
| edge | from, to, traffic (opcional, padrão "0"), closed (opcional, padrão false) |
| facility | id, node, kind (food/drink/fun), price, queue (opcional, padrão "0"), open (opcional, padrão true) |
| npc | start, needs (food/drink/fun de 0 a 100), budget, intent (opcional/null), weights (opcional) |
| weights | distance, wait, price (padrão "1", "1", "0", respectivamente) |

Todos os pesos, trânsito, fila, preço e orçamento devem ser racionais
não negativos. maxBits é inteiro de 1 até 4096, como no comparador radical.
O orçamento é uma restrição de elegibilidade; o peso de preço permite
também incorporá-lo ao custo. A opção de intenção explícita restringe
os destinos à categoria indicada mesmo com necessidade zero. Sem essa
opção, o sistema considera apenas necessidades positivas e dá prioridade
à necessidade mais alta que possa ser satisfeita.

```js
import {verify} from './src/verify.mjs'
const world={
  nodes:[
    {id:'cross',point:['0','0']},
    {id:'left',point:['-3','4']},
    {id:'right',point:['6','0']}
  ],
  edges:[{from:'cross',to:'left'},{from:'cross',to:'right'}],
  facilities:[
    {id:'restaurant',node:'left',kind:'food',price:'3',queue:'0'},
    {id:'ride',node:'right',kind:'fun',price:'5',queue:'1'}
  ]
}
const npc={start:'cross',needs:{food:'90',drink:'10',fun:'20'},budget:'10'}
const result=verify({version:1,op:'decideNpc',args:[world,npc,128]})
console.log(result.status,result.result.nextNode) // verified left
```

Um resultado verified contém a decisão, não afirma que a função de
utilidade representa qualquer comportamento humano real. action go
indica caminho a seguir e nextNode; arrived indica que a unidade
já está no nó da instalação; idle indica ausência de destino elegível.
target, intention e path explicitam a escolha. cost contém radicandos
dos comprimentos ponderados e uma parcela rational penalty. price
e remainingBudget são previsão da compra, nenhum estado é modificado
pelo módulo (o consumidor confirma pagamento na chegada). idle
retorna path vazio, e destino, intenção, próximo nó e custo nulos.
Inputs inválidos produzem invalid e diagnóstico.

## Certificação e busca

A distância de uma aresta, com peso w, é sqrt(w²*(dx²+dy²)).
É calculada com a aritmética racional e a geometria existentes. O
módulo agrupa custos racionais de trânsito, fila e preço em P>=0;
sqrt(P²)=P, logo dois custos podem ser comparados pelo núcleo
compareRadicalSums. Não há arredondamento em ponto flutuante nos custos.
O adaptador `src/cost-comparison.mjs` delega agora ao seletor de
`src/radical-selector.mjs`: cancelamento exato, comparação por quadrados
quando sobra um componente de cada lado, triagem diádica curta, momentos
dirigidos da etapa 3 em janelas estreitas, e fallback por momentos
anteriores e classes quadradas/intervalos refinados. A ordem depende dos
radicandos; critérios heurísticos escolhem o método, nunca o sinal.
O orçamento maxBits governa somente a aproximação diádica, não a prova
racional nem algébrica. O resultado inconclusivo continua bloqueando
a decisão. Veja [especificação e novos resultados](npc-selector.md).

A busca usa Dijkstra (algoritmo clássico para pesos não negativos)
com implementação própria. Filtra arestas fechadas, calcula
alcançabilidade, elimina destinos impossíveis e fixa a maior
prioridade. Filtra também nós que não conduzem a um alvo selecionado,
busca o menor custo de trânsito para cada nó-alvo e acrescenta o
custo específico da instalação. Como somas de pesos não negativos
preservam a ordem, a menor etiqueta de um nó é definitiva quando
ele é selecionado. A fila de prioridade é uma seleção linear
(dado o limite pequeno de nós), não heap. A decisão é ótima dentro
das regras de prioridade e custo definidas, se todas as comparações
necessárias forem certificadas. Empates provados são determinísticos:
ordenação ASCII de IDs, primeira rota mínima encontrada para cada nó,
primeira instalação de menor ID entre custos iguais. A entrada
pode ser reordenada sem alterar a escolha. Uma comparação inconclusiva
interrompe a decisão com status inconclusive, result null e diagnóstico
precision_budget_exhausted. A busca é conservadora e pode interromper
mesmo quando uma análise global mais refinada resolveria a decisão.

As etapas do relatório registram destinos elegíveis e descartados
(com motivo), prioridade, nós consolidados, rotas e comparações
(incluindo radicandos, intervalos e certificado por momentos quando
utilizado). O custo interno pode gerar números maiores que o limite
dos escalares fornecidos pelo usuário; ele é calculado diretamente
por inteiros e racionais internos, sem reconverter para o limite de
entrada. O relatório completo é voltado à auditoria e não otimizado
para volume de dados por quadro.

## Parque experimental

`node examples/npc-park.mjs 128 10 3`

Mapa próprio de oito nós e quatro instalações: bistro (preço 5), snack
(preço 2), água (preço 2), atração (preço 7), com duas saídas da
encruzilhada. O cenário cria quatro perfis (fome com orçamento 10,
sede, diversão, fome com orçamento 3). Os perfis partem da entrada.
A cada tick, o simulador tira um retrato de todos os visitantes ativos,
atualiza o custo de trânsito com ocupação de nós e o custo de fila
com chegadas no tick anterior. Todos decidem contra o mesmo snapshot;
um visitante se desloca no máximo uma aresta por tick e decide novamente
ao chegar. O serviço é instantâneo após decidir arrived e satisfaz
uma necessidade; esse visitante encerra o percurso. O orçamento só é
debitado nessa chegada. Entradas podem ser simultâneas ou escalonadas
em até quatro ondas. O modelo de fila é um indicador de custo e
não uma fila física com capacidade e duração de atendimento.

Resultados reais em Node 24.24.0, dez ticks máximos por cenário:

| Visitantes | Ondas | Ticks executados | Decisões verificadas | Comparações de custo | Chegaram | Inconclusivas |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 24 | 1 | 4 | 96 | 750 | 24 | 0 |
| 128 | 1 | 4 | 512 | 4.064 | 128 | 0 |
| 128 | 3 | 6 | 512 | 3.388 | 128 | 0 |

Os 128 visitantes distribuíram-se em 32 por instalação por causa da
proporção construída de perfis (não se afirma resultado estatístico
universal). Com três ondas, os custos das filas de fato mudaram após
as chegadas (ex.: bistro de 0 para 11 no quinto tick). Testes separados
demonstram mudanças de destino por preço/fila, e de próxima aresta
por trânsito ou fechamento de via. A simulação não é um teste de FPS
nem de movimentação física em jogos.

### Caso adversarial geométrico histórico

A origem é (0,0), o destino (2M,0), M=10^60.
A rota A passa por (M,2), a rota B passa por (M,1). Os comprimentos
são 2 sqrt(M²+4) e 2 sqrt(M²+1). O motor certifica B como a rota
mais curta com um orçamento diádico de apenas 16 bits, usando o
certificado por momentos em duas comparações da busca. Sem esse
certificado, a aproximação diádica inicial fica inconclusiva.

No caso análogo com alturas racionais 1/2 e 1/3, o recorte atual de
momentos não se aplica porque os radicandos não são inteiros. Com
orçamento de 16 bits o motor retorna inconclusive sem escolher
uma trajetória. A 512 bits, o comparador diádico resolve e seleciona
a rota B (altura 1/3). No seletor atual, os dois casos simples são resolvidos por quadrados
exatos, sem exigir momentos ou 512 bits. Para exercícios de momentos
e casos ainda inconclusivos, consulte as rotas com segmentos distintos
da [nova campanha](npc-selector.md). Estes casos não alegam tratamento
geral de todas as somas de raízes.

## Reprodução e testes da primeira etapa (histórico)

- `node --test`: 82 aprovados, 0 falhas (66 anteriores, 16 novos).
- Casos de necessidades, intenção explícita, custo e preço, fila,
  replanejamento, ruas fechadas/dirigidas, ciclo com aresta de custo zero,
  empates estáveis, débito previsto, imutabilidade, entradas inválidas,
  falta de objetivo, orçamentos de precisão, caso de cancelamento de ordem 6
  e três simulações. A busca foi comparada com enumeração exaustiva
  de caminhos simples em 30 pequenos grafos determinísticos com
  custos inteiros.
- Dois testes adversariais falharam inicialmente porque uma fixture
  compartilhava objeto de instalação que outro teste havia alterado;
  isolamos a fixture com cópia própria. Após essa correção os 82
  testes passaram.
- Os [dados](dados/npc-estudo-1.json) preservam a primeira etapa.
  `node examples/npc-report.mjs` executa o exemplo com o núcleo atual;
  portanto seus relatórios de estratégias não coincidem byte a byte com
  a versão histórica.
- O núcleo usa ESM sem dependências de Node; os exemplos CLI usam Node.
  Validação de navegador, integração com Terrania/City Horizon/Lan House
  Simulator e teste de performance real ainda não foram realizados.
- Arquivos: src/npc-decision.mjs, src/cost-comparison.mjs,
  src/radical-moments.mjs, src/geometry.mjs, src/verify.mjs,
  experiments/radical-separation-moments.mjs, examples/npc-park.mjs,
  examples/npc-report.mjs, test/npc-decision.test.mjs,
  docs/jogos/decisao-npc.md, docs/jogos/dados/npc-estudo-1.json.
  README e docs/nucleo.md receberam ligações ao contrato.
- Referências internas: [comparação exata de radicais](../matematica/radicais.md),
  [etapa 2](../matematica/radicais-etapa2.md). Fundamentos clássicos:
  distância euclidiana, aritmética racional, algoritmos de caminhos
  mínimos de Dijkstra, Taylor e prova por intervalos. Código
  independente, nenhuma implementação externa consultada ou copiada.

Próximo incremento: simulação visual 2D, taxa de atualização medida,
cache de trajetórias, filas reais com capacidade e tempo de serviço,
evitar replanejamento oscilatório e integrar eventos de mudança do
mundo. Só então medir o impacto no jogo em navegador.

O incremento seguinte foi implementado no
[Parque Geo 2D](parque-2d.md), com ambiente visual independente,
filas FIFO, movimento por segmentos e mudanças durante a simulação.
