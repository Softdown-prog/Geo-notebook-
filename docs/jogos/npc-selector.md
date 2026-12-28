# Seletor matemático automático — decisão de NPCs e workers

Geo Notebook · Rodrigo Lopes (Softdown / Softload) · 28/12/2026 (Brasília).

Base examinada: `4a9c32671e282ee6de1555448fe9260041fd73a6`.
Antes desta implementação, foi necessário restaurar os 14 arquivos que
estavam gravados como Base64 literal na árvore remota. O commit separado
`c4ec64c00cb62bc3bf958790e0cbeccd928528e0` decodifica exatamente uma camada,
sem alterar qualquer regra, licença ou formato de certificado. A árvore
restaurada foi testada integralmente: 318 aprovados, zero falhas.
Nenhuma dependência externa, modelo de IA, serviço pago ou outro repositório.

## Arquitetura e decisão

O núcleo permanece JavaScript ESM/BigInt, importável no navegador. O
contrato público permanece `verify({version:1,op:'decideNpc',args:[world,npc,maxBits]})`.
A política de objetivos, as restrições de orçamento, disponibilidade de
destinos e a busca Dijkstra não mudaram. O que muda é **como a comparação
exata entre dois custos é selecionada**.

`src/cost-comparison.mjs` representa custo por soma de raízes de
radicandos racionais não negativos e soma uma raiz do quadrado da
penalidade não negativa. Delega ao seletor em `src/radical-selector.mjs`.

1. Cancelar radicandos idênticos e zeros. Se não restar nenhum, há
   igualdade demonstrada. Se sobrarem apenas termos de um lado, a soma
   residual é estritamente positiva ou negativa.
2. Se restar um componente de cada lado, com multiplicidades m e n,
   comparar m²*a com n²*b, pois m*sqrt(a) e n*sqrt(b) são não negativos.
   Isso também permite provar empates entre raízes diferentes.
3. Para janelas muito estreitas de radicandos inteiros grandes,
   tentar diretamente o algoritmo de momentos da
   [cancelamento adaptativo de momentos](../matematica/radicais-etapa3.md).
   O critério antecipado é cardinalidade residual igual, menor radicando
   pelo menos 2^32 e largura da janela no máximo um quarto da base.
4. Nos demais casos, e quando a tentativa antecipada não resolve,
   usar uma cota diádica curta de até min(8,maxBits) bits, sem cálculo
   de classes quadradas. Para x=n/d, f=floor(sqrt(floor(n*2^(2b)/d))),
   então f/2^b <= sqrt(x) <= (f+1)/2^b, com limite superior igual ao
   inferior quando o quadrado é exato. A multiplicidade negativa inverte
   os limites. A soma dos intervalos separa o sinal ou permanece indecidida.
5. Se a triagem falhar, usar momentos dirigidos (quando aplicáveis e
   ainda não tentados). O domínio é de até 64 termos por lado, inteiros
   canônicos com até 128 dígitos, largura <= base/4 ou <= 512, orçamento
   fixo de grau 12. Preservar o método anterior de momentos para casos
   não certificados, inclusive construções internas de inteiros maiores.
6. O fallback completo usa classes de razão quadrada e cotas diádicas até
   maxBits, incluindo identidades não capturadas anteriormente. Se não
   resolver, retorna null, e a decisão de NPC fica inconclusiva, sem
   escolher uma rota arbitrária.

As regras de seleção (limites da janela, orçamento de grau e bits)
são heurísticas de custo, não teoremas sobre o sinal ou garantia de
tempo ótimo. Todas as escolhas de sinal dependem de prova algébrica ou
intervalar. maxBits limita apenas cálculos diádicos, como antes; não
limita passos de aritmética inteira nem o grau de Taylor.

Os relatórios preservam args/proof/strategy e acrescentam
`selection.attempts` em ordem de execução. Novos valores:
`radical_exact` e `radical_interval`; `radical_moments` distingue
`moment.method: directed-taylor` ou `legacy-taylor`;
`radical_refined` e `inconclusive` indicam o fallback.
As provas da triagem contêm os radicandos, multiplicidades e, quando
aplicável, os limites inteiros ou quadrados comparados. Uma prova por
momentos dirigidos contém `moment.certificate`, verificável em Python.
O certificado opera sobre as listas residuais após cancelamento; para
vinculá-lo aos custos originais, conferir que as multiplicidades
assinadas residuais reconstruídas a partir de args coincidem com as do
certificado (ignorando zeros). O certificado isolado não prova a
correção de todo o percurso, a autoria ou as regras do mundo. O
comparador geral público compareRadicalSums não foi substituído.
O argumento opcional interno de decideNpc para injetar comparador serve
apenas aos experimentos de referência, não altera o contrato JSON.

## Workers determinísticos e barreira de decisão

`src/queue/npc-batch.mjs` fornece duas formas de execução Node:

```js
import {npcDecisionBatch,createNpcDecisionPool} from './src/queue/npc-batch.mjs'

// Para um lote isolado:
const reports = await npcDecisionBatch({world,npcs,maxBits:128},{workers:4})

// Para vários ticks, reutilizando os mesmos workers:
const pool = createNpcDecisionPool({workers:4})
try {
  const first = await pool.run({world,npcs,maxBits:128})
  // Aplicar first em ordem estável, depois montar o próximo snapshot.
} finally { await pool.close() }
```

Os NPCs recebem um snapshot JSON copiado, sem estado compartilhado
mutável. Entradas são particionadas em blocos contíguos, não há corrida
para aplicar resultados; a ordem de retorno é exatamente a ordem de
entrada, ainda que os workers terminem em momentos diferentes.
O pool residente aceita apenas um lote ativo; fechar é idempotente.
Falhas de worker são rejeitadas, não transformadas em falsos resultados.
Resultados individuais inválidos e inconclusivos são mantidos em seus
envelopes do verify. A simulação de exemplo `simulateParkWorkers`
reutiliza o pool a cada tick e espera pela barreira de todos os NPCs
antes de aplicar decisões, preservando a política e as filas da
`simulatePark` serial. Não é um agendador de movimento físico.

Limites: 1 a 8 workers, 1 a 1.024 NPCs por snapshot, 2 MiB de entrada JSON,
orçamento de admissão de 1.048.576 unidades (NPCs × max(1,nós²+arestas+instalações)).
O grafo continua limitado pelo contrato v1 a 32 nós, 160 arestas, 32
instalações. Cada worker tem limite configurado de 128 MiB de geração
antiga do heap; isso não representa limite total de RSS do processo.
Não há checkpoint durável nem medida de pico de memória nesta etapa.
Executar em 1 worker evita threads adicionais. O exemplo HTML
`examples/park-live/standalone.html` foi reconstruído com o seletor,
mas continua serial no navegador; a fila de workers deste incremento
é para Node.js, sem prometer Web Workers ou fps em dispositivos reais.

## Casos de pesquisa

- Rotas simples de alturas racionais quase idênticas, anteriormente
  inconclusivas a 16 bits, agora são resolvidas por quadrados exatos
  mesmo a 1 bit quando resta um componente de cada lado.
- M=10^60, origem (0,0), destino (2M,5000), caminhos intermediários
  (M,1000) e (M,2000). A diferença de somas de raízes é certificada
  por momentos com apenas 16 bits de orçamento diádico, embora a
  largura absoluta exceda o limite antigo de 512. A rota via (M,2000)
  é a menor. O sinal também foi confirmado pelo comparador anterior
  com orçamento alto, 4096 bits.
- Variante com alturas 1/2, 1/3 e destino 5/4: a comparação final de
  radicandos racionais distintos permanece inconclusiva a 16 bits;
  a 512 bits o fallback seleciona a rota via 1/2. Não inventamos uma
  rota para o caso de orçamento insuficiente.
- Sexta e sétima ordens de cancelamento da etapa 3 são testadas
  diretamente no seletor; o caso de 64 termos por lado não é um
  percurso de 64 arestas do motor, que tem um limite menor de nós.

## Medições reais

Dados integrais, tempos brutos e hashes dos relatórios:
[dados/npc-selector-report.json](dados/npc-selector-report.json).
Node 24.24.0, Linux x64, AMD EPYC 9V45, paralelismo informado 9.
Mediana de três repetições após aquecimento, milissegundos por lote.
O cronômetro da comparação/decisão inclui preparação e construção das
provas; o hash e a validação são conferidos fora do tempo medido.
O comparador anterior foi preservado como referência de pesquisa
(`experiments/npc-selector-reference.mjs`), com o mesmo cálculo
de custos e a mesma busca.

| Comparações de custo | Casos | Anterior (ms) | Seletor (ms) | Decisões exatas, anterior → atual |
|---|---:|---:|---:|---:|
| Racionais comuns | 500 | 16,350 | 2,963 | 500 → 500 |
| Ordem 6, base 10^120 | 300 | 111,100 | 9,918 | 300 → 300 |
| Ordem 7, 64 termos/lado, base 10^120 | 300 | 242,529 | 44,283 | 0 → 300 |

No caso de mesma cobertura, aproximadamente 5,52× e 11,20× de redução
no tempo total de lote, respectivamente. Na sétima ordem não faz sentido
apresentar um fator de velocidade de resolução porque o anterior não
decidiu os casos naquele orçamento. Todas as 1.100 comparações também
foram conferidas contra o comparador de classes quadradas a 4096 bits.

### Decisões completas e workers

| Snapshot | NPCs | Anterior serial | Novo serial | 4 workers novos | 4 residentes aquecidos | Verificados anterior → atual |
|---|---:|---:|---:|---:|---:|---:|
| Parque usual | 1024 | 73,837 | 53,153 | 187,428 | 57,660 | 1024 → 1024 |
| Inteiros próximos, 16 bits | 512 | 21,874 | 19,699 | 101,760 | 19,832 | 0 → 512 |
| Racionais próximos, 16 bits | 256 | 9,485 | 27,631 | 107,588 | 20,222 | 0 → 0 |
| Racionais próximos, 512 bits | 256 | 95,090 | 43,502 | 101,629 | 27,574 | 256 → 256 |

São 2.048 pedidos de decisão por campanha, 1.792 verificados e 256
inconclusivos no seletor atual. O comparador anterior verificou 1.280
e retornou 768 inconclusivos. Os NPCs compartilham snapshots e alguns
perfis repetem-se, portanto esses números não são contagens de
instâncias matemáticas distintas. Todas as decisões verificadas
anteriormente permaneceram idênticas; para as 512 recém-resolvidas,
o comparador anterior com 4096 bits confirmou o mesmo resultado.
Os 512 certificados de momentos emitidos pela campanha (podem incluir
repetições) passaram no verificador Python. O exemplo exportável está
em [dados/npc-selector-certificate.json](dados/npc-selector-certificate.json).

Todos os modos 1, 2 e 4 workers devolveram **o mesmo SHA-256 do JSON
completo** da execução serial (não apenas o mesmo caminho). O teste
automatizado adicional inclui 8 workers, casos inválidos, empate,
inconclusão, encerramento do pool e concorrência rejeitada.
Os pools aquecidos excluem a criação inicial/encerramento do cronômetro;
as chamadas de lote isolado incluem esses custos. Para os racionais
a 512 bits, o pool de 4 residentes foi cerca de 1,58× mais rápido que
o novo seletor serial naquele lote. Lotes isolados foram mais lentos
que o serial devido à criação e comunicação de threads; o caso
racional de baixa precisão também chega mais longe antes de desistir.
Não há ganho garantido.

Simulação de 128 visitantes, três ondas, seis ticks e 512 decisões:
128 chegaram, nenhuma inconclusão; 2.016 comparações exatas e 1.372
por intervalo curto. JSON idêntico entre serial e pool residente.
Medianas 45,219 ms serial e 112,738 ms com 4 workers incluindo
inicialização/finalização de pool. Lotes pequenos não justificam
paralelismo neste ensaio; recomenda-se serial para um parque assim,
workers persistentes para lotes pesados após medir no hardware alvo.

## Reprodução, testes e continuidade

```sh
node --test test/radical-selector.test.mjs test/npc-decision.test.mjs test/npc-batch.test.mjs
node experiments/npc-selector-report.mjs
python3 experiments/check-moment-certificate.py < docs/jogos/dados/npc-selector-certificate.json
node examples/park-live/build.mjs
node --test
```

A suíte do seletor contém campanha diferencial de 1.600 pares racionais
com orçamento variável, preserva os resultados certificados do comparador
anterior e confronta os resultados com o comparador de orçamento alto.
Os fundamentos matemáticos são monotonicidade da raiz não negativa,
aritmética racional, limites por raiz inteira, classes quadradas,
Dijkstra e Taylor (referências internas da etapa 3). A certificação respeita os domínios e orçamentos documentados.

Próximo passo: perfilamento em jogos e hardware real, política de
despacho serial/worker baseada em tamanho e carga (sem alterar a
matemática), reuso de snapshots compilados e cache invalidado por
mudança de mundo, com provas/relatórios compactos opcionais. Não se
promete desempenho em Unreal, Web Workers, mobile ou FPS sem medir.

Validação final: 28/28 testes direcionados; suíte completa da árvore
restaurada e atualizada: **330/330**, zero falhas (16,06 s).
A suíte inclui os testes existentes de geometria, física, certificados,
parque visual (DOM/Canvas simulado) e os novos testes diferenciais,
workers e pool. O HTML do parque foi reconstruído com o núcleo atual;
não houve teste em navegador físico nem medição de FPS.

## Continuação

O [despachante automático](npc-dispatch.md) combina este seletor matemático
com lotes seriais/paralelos, cache por mundo e cache de sinais certificados.
