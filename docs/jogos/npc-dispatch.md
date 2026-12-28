# Despachante automático de NPCs — incremento de 28/12/2026

Softdown / Geo Notebook. Base Git: b75dd29f0cda0c8dca20a301e12102e5cfc7c21f.
O seletor matemático anterior continua responsável pela comparação de radicais
(TOPP 33); o despachante agora escolhe **onde** executar a mesma regra.
Não há modelo de IA, serviço externo nem dependência nova.

## Contrato e arquitetura

```js
import {createNpcDispatcher} from './src/queue/npc-dispatch.mjs'
const dispatcher = createNpcDispatcher({workers:4, mode:'auto'})
try {
  // Opcional, durante o carregamento do mapa:
  await dispatcher.warmWorkers()
  // Cada lote recebe um snapshot JSON: {world,npcs,maxBits}.
  const {reports,dispatch} = await dispatcher.run(snapshot)
  console.log(dispatch, dispatcher.stats())
} finally { await dispatcher.close() }
```

O contrato de snapshot é o mesmo de npcDecisionBatch (1–1024 NPCs por lote,
uma barreira por tick). A ordem e o envelope completo de verify são preservados.
O chamador pode escolher mode serial, parallel ou auto. Com apenas um worker
a execução é serial. Auto primeiro procura decisões já verificadas; reúne
pedidos idênticos no mesmo lote; executa apenas as faltas únicas.
O score é unique × max(1,nodes²+edges+facilities)
× max(1,ceil(maxBits/128)) × max(1,ceil(digits/16)), sendo digits o maior
comprimento textual das coordenadas, limitado a 256. Com pelo menos 64 faltas
únicas, usa paralelismo quando score ≥ 400000 a frio ou ≥ 60000 com pool residente.
Os três limiares são configuráveis. Heurística inicial, não garantia de
latência nem parte da prova; não usa tempos de execução para decidir.
Cada thread residente recebe um trecho contíguo do lote; junta-se na ordem
original. A preinicialização é explícita e não deve acontecer a cada quadro.
Uma chamada concorrente no mesmo despachante é rejeitada; feche após a barreira.

## Dois caches independentes

- Decisões: conteúdo JSON integral do mundo delimita o cache; mudança de
  filas, ocupação, custos ou qualquer campo do mundo invalida todas as decisões.
  Dentro do mundo, chave = JSON de [maxBits,npc]. A ordem textual faz parte
  da chave (mudanças equivalentes de serialização podem perder acertos).
- Matemática: por contexto de execução, chave dos radicandos racionais ordenados
  e orçamento de bits; independe do mapa e pode sobreviver à troca do mundo.
  Guarda apenas comparações com sinal certificado, inclusive zero.
- Apenas status verified é armazenado para decisões. Invalid/inconclusive não
  são reutilizados entre lotes. Cada relatório é um objeto independente.
- LRU por entradas e bytes serializados (chave + JSON): decisões 1024 e 8 MiB;
  matemática 1024 e 2 MiB por contexto por padrão. Até oito threads, além
  dos contextos seriais. Limites configuráveis, zero desliga o cache.
  Não é limite de RSS/heap total: snapshots, objetos temporários e threads
  possuem custos adicionais. Não há persistência em disco.

## Experimento reproduzível

`node --test test/npc-dispatch.test.mjs` e
`node experiments/npc-dispatch-report.mjs`.
[Dados completos](dados/npc-dispatch-report.json), Node v24.24.0, Linux x64,
AMD EPYC 9V45, 9 CPUs disponíveis; medianas de três amostras, ms.
Serial e residente4 de referência não usam o cache de decisões; a inicialização
do pool residente fica fora da medição. Auto frio inclui criação se necessária.
Auto preinicializado exclui o tempo de warmWorkers, medido separadamente.

| Cenário | Serial | Residente 4 | Auto frio | Auto repetição | Auto preinicializado | Custo de warmWorkers |
|---|---:|---:|---:|---:|---:|---:|
| 1024 pedidos, 4 perfis | 73,302 | 73,569 | 24,902 | 23,359 | 24,727 | 111,274 |
| 384 perfis distintos | 16,265 | 20,395 | 25,547 | 9,305 | 29,752 | 66,328 |
| 512 perfis racionais próximos | 100,105 | 76,651 | 124,520 | 11,285 | 96,081 | 68,566 |

Nos três lotes (1920 pedidos) todos os relatórios foram verificados e
idênticos entre estratégias; também se conferiu a paridade após mudar o
mapa. O primeiro lote calculou 4 decisões e reuniu 1020 repetições.
Na segunda execução, todos os pedidos de cada cenário vieram do cache.
O caso mais complexo escolheu paralelismo com os workers já residentes;
a frio ficou serial, evitando custo de inicialização, mas a manutenção do cache
e as cópias tornam-no mais lento que a referência serial nessas entradas únicas.
Não se promete ganho universal. O custo de preinicialização precisa ser
amortizado; o cenário pequeno não se beneficia de forçar múltiplas threads.

Simulação de parque, 128 visitantes em três ondas, seis ticks:
512 decisões verificadas, 128 chegadas, 48 cálculos novos, 464 reunidos,
cinco invalidações de mundo. Os resultados e o estado final são idênticos
à simulação serial; mediana 28,969 → 15,639 ms (1,85× neste ensaio).
O cache de operações matemáticas reutilizou 216 comparações.
Não são 512 NPCs distintos nem medição de FPS/latência mobile.

## Próximo passo

Calibrar perfis por hardware, testar mundos maiores em vários ticks,
medir RSS real e latência p95, reduzir tamanho do relatório transmitido sem
perder sua verificabilidade. O despachante atual é Node.js; não substitui
a simulação visual browser nem implementa Web Workers.
