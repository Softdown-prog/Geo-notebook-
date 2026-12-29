# Geo Notebook — laboratório C++17 × C++20

Projeto de Rodrigo Lopes (Softdown / Softload). [Licença](../LICENSE.md).
Incremento de 29/12/2026, sobre a revisão de calibração
`b4f4a905035dd698deb1ec93a59b6d2473925ee2` (PR #6).
A base anterior de main era `9fc102f824bb15d71ed4e852fff206ffd08f4799`.

## Objetivo e arquitetura

Preservar o núcleo racional, a sonda original C++17 e a calibração
CPU/GPU. O laboratório nativo é opcional e compila **um único código-fonte
original** em C++17 e C++20. O núcleo ECMAScript recebe medições em JSON,
verifica equivalência das cargas e compara tempos por aritmética racional.
Não há dependências externas nem instruções de CPU específicas adicionadas.
Não é analisador de código C++ nem integra o SDL diretamente.

```sh
# Node 24 e g++ com suporte a C++20 e sua biblioteca padrão
node examples/concurrency-lab.mjs > concurrency-report.json
# Máximo de workers (1–16) e repetições (3–15), por exemplo na VPS:
node examples/concurrency-lab.mjs 4 5 > vps-concurrency.json
```

Usa CXX (g++ por padrão), compila com -O2 -pthread e remove os executáveis
temporários após a campanha. Se a biblioteca C++20 não tiver os recursos,
a compilação falha explicitamente, sem inventar medições e sem reduzir a
versão dos outros módulos. A sonda C++17 de desempenho permanece independente.

## Desenho experimental

Cada cenário tem três variantes: baseline C++17; **mesmo baseline
compilado em C++20** (controle do padrão); mecanismo específico do C++20.
A diferença entre o controle e o mecanismo é mais informativa do que a
diferença bruta entre padrões. Não atribuímos uma diferença ao compilador
sem excluir ruído de execução; não há expectativa de que C++20 seja
automaticamente mais rápido.

| Cenário | C++17 / controle C++20 | Mecanismo C++20 | Carga fixa |
| --- | --- | --- | --- |
| spawn | std::thread e join | std::jthread e join | 24 lotes × 16.000 itens |
| fanin | contador protegido por mutex + CV | std::latch | 24 lotes × 16.000 itens |
| frame | barreira reutilizável mutex + CV | std::barrier | 120 etapas × 4.000 itens |
| queue | fila circular, mutex + duas CVs | std::counting_semaphore + mutex | 48 × 256 tarefas, capacidade 64 |
| handoff | sequência protegida por mutex + CV | std::atomic::wait/notify_one | 5.000 trocas bidirecionais, 1 worker + thread principal |

A criação de threads e o trabalho de sincronização fazem parte do tempo.
O cenário spawn usa join explícito nas duas variantes, não mede cancelamento
cooperativo de jthread. Fanin aguarda conclusão e depois junta as threads.
Frame mantém workers persistentes: a thread principal abre e fecha cada
fase, consome os resultados após sincronização e inicia a fase seguinte.
É um modelo útil para preparar física, IA, chunks ou dados de desenho,
não uma chamada a SDL. Queue conserva o mesmo mutex do buffer nas duas
variantes; o semáforo troca a forma de aguardar espaços e itens, não torna
a fila lock-free. Handoff transmite uma alteração de estado por vez via
release/acquire ou mutex, não usa busy-loop ativo.

A mistura inteira modular é igual para todas as variantes. Soma de
checksums tem oráculo serial calculado fora do cronômetro; trabalho total
permanece fixo quando variam workers. A fila entrega índices distintos e
usa sentinelas após o último item. O checksum confirma a carga nas
execuções testadas, não prova ausência universal de data races ou deadlocks.
Os tests nativos incluem capacidade 1, divisão de itens menor que workers,
trials de todos os mecanismos e rejeição de primitivas C++20 em C++17.

O tempo principal é steady_clock em ns. Tempo CPU agregado do processo
vem de std::clock em ticks com CLOCKS_PER_SEC explícito; não são ciclos
físicos. Não houve nova medida física de PMU/GPU neste incremento.
Os contadores da campanha de hardware anterior continuam separados.

O controlador descarta um aquecimento de cada variante/configuração,
executa cinco rodadas por padrão, rotaciona a ordem das três variantes e
registra hardware/compilador e todas as amostras. Não fixa afinidade,
frequência, prioridade nem elimina interferências do ambiente. É uma
campanha descritiva, não teste de significância ou previsão para outra CPU.
Corrotinas e scheduler assíncrono são próximos experimentos: corrotinas
não criam paralelismo por si, portanto não foram apresentadas como
substituição direta de threads.

## Contrato matemático

`compareConcurrency` recebe `{"samples":[...]}` (9–1024 amostras).
Campos obrigatórios: standard (17 ou 20), scenario, mechanism, workers,
rounds, itemsPerRound, capacity, trial (1–15), wallNs, cpuClockTicks,
cpuClockTicksPerSecond, checksum. Campos de tempo e checksum são strings
inteiras uint64; wallNs e cpuClockTicksPerSecond positivos, ticks CPU
podem ser zero ou null. As contagens são números inteiros com limites
do coletor. Cada grupo de cenário/workers/rounds/itens/capacidade deve
ter as três variantes, com pelo menos três trials pareados e checksum
idêntico. Não compara cargas diferentes nem aceita combinação inválida
de padrão/mecanismo. A origem de amostras fornecidas por terceiros não
é autenticada.

Result: medianas, mínimos/máximos, tempo CPU mediano, speedup de cada
comparação (mediana baseline dividida pela mediana candidata), mediana
das razões pareadas, contagem de vitórias e classificação descritiva
das faixas amostrais. faster_nonoverlapping significa que o maior tempo
observado da candidata foi menor que o menor do baseline; overlap_or_tie
indica sobreposição ou empate; slower_nonoverlapping é o inverso.
Nenhum dos três constitui prova probabilística nem garantia de ganho.
Um resultado verified confirma a matemática e validação do contrato
para as amostras fornecidas, não a origem das medidas.

## Resultados observados em 29/12/2026

[Dados brutos e comparação racional](concurrency-lab-evidence.json).
Executor Linux x64 AMD EPYC 9V74, 9 CPUs lógicas disponíveis, g++ 14.2.0,
Node 24.24.0. Não é o PC ou a VPS do titular.
17 grupos de comparação, 255 amostras cronometradas (85 de cada variante),
15 por grupo, 51 aquecimentos descartados. Checksum igual em cada trio e
comparado com oráculo serial nas 255 execuções.

Medianas em ms (menor é melhor), seleção relevante à VPS de 4 vCPU;
handoff usa apenas um worker. Valores completos no JSON.

| Cenário | Workers | Baseline C++17 | Controle C++20 | Primitiva C++20 | Ganho vs controle |
| --- | ---: | ---: | ---: | ---: | ---: |
| spawn / jthread | 4 | 6,315 | 8,352 | 6,955 | 1,20× |
| fanin / latch | 4 | 12,369 | 7,696 | 7,887 | 0,98× |
| frame / barrier | 4 | 15,110 | 16,203 | 20,849 | 0,78× |
| queue / semaphore | 4 | 56,617 | 55,240 | 36,479 | 1,51× |
| queue / semaphore | 8 | 78,834 | 87,094 | 267,466 | 0,33× |
| handoff / atomic_wait | 1 | 96,322 | 98,316 | 5,596 | 17,57× |

Handoff venceu 5/5 contra controle C++20 com faixas não sobrepostas
(17,21× frente ao C++17). Semáforo com quatro workers ganhou 3/5 contra
controle e teve faixas sobrepostas: candidato para novo teste, não
recomendação definitiva. Com oito workers perdeu 5/5 com faixas
não sobrepostas. Os demais cenários têm faixas sobrepostas nas
comparações com o controle. Latch parece mais rápido que C++17 com
quatro workers, mas não supera seu próprio controle C++20 em mediana;
isso ilustra a razão de incluir o controle. A barreira de quatro workers
ficou mais lenta nesta carga pequena. Resultados não demonstram que
a biblioteca C++20 ou seu compilador seja mais rápido em geral.

Para o motor SDL3 / C++20: testar `atomic::wait` na troca de estados
entre threads quando o protocolo tiver uma única alteração pendente;
testar semáforos com poucos workers em filas limitadas; preservar
`jthread` quando o benefício de ciclo de vida/cancelamento justificar
a escolha. Medir cargas maiores de física/IA/geometria antes de trocar
barreiras, e manter operações SDL que exigem thread principal nessa
thread. O laboratório não executa nem modifica o motor do titular.

## Testes e referências

```sh
node --test test/concurrency-lab*.test.mjs
node --test
```

As primitivas são as interfaces públicas da biblioteca padrão de
C++17/C++20: thread, condition_variable, jthread, latch, barrier,
counting_semaphore e atomic::wait/notify_one. As cargas, interfaces
de comparação e implementações dos controles foram escritas para
o Geo Notebook, sem copiar código externo.

Verificação final: 5 novos testes (4 do contrato e 1 nativo, cobrindo
ambos os padrões e todas as cinco famílias). Suíte completa:
**410/410 aprovados**, sem falhas nem skips, contra 405 do incremento
anterior. Recalculamos a comparação a partir das 255 amostras brutas
e confirmamos igualdade exata com o JSON salvo.
