# Geo Notebook — CPU, GPU e concorrência

Projeto de Rodrigo Lopes (Softdown / Softload), 29/12/2026. [Licença](../LICENSE.md).

## Arquitetura e decisão

O núcleo original de frações BigInt continua em ECMAScript, sem dependências.
`src/performance.mjs` registra quatro operações no contrato JSON v1.
Elas são independentes de linguagem: um agente pode fornecer o perfil de
uma função C++, C, Go, Rust, Java, Python ou JavaScript. Nenhuma operação
interpreta código-fonte nem lê o hardware automaticamente.

A entrada é `{"version":1,"op":"nome","args":[objeto]}`. Campos abaixo são
obrigatórios, sem extras. Quantidades são strings de inteiros ou frações
não negativas, com os limites do núcleo racional. Frequências, taxas,
CPI, prazos e duração de tarefas precisam ser positivos. Frações de
paralelismo são de 0 a 1; utilização GPU é maior que 0 e no máximo 1.
Contagens de workers/núcleos são números JSON inteiros de 1 a 4096;
lanes GPU de 1 a 10.000.000. Resultados racionais são strings reduzidas.
Entradas inválidas retornam diagnóstico no envelope.

**Verified significa que o modelo matemático foi calculado; não que a
máquina real foi medida.** Os três modelos de desempenho usam
`kind: conditional_model` e o escalonador `deterministic_simulation`.
Não são certificados pelo verificador independente v1 existente.

## CPU: cpuBudget

| Campo | Unidade |
| --- | --- |
| instructions | instruções dinâmicas estimadas (ou média de perfil) |
| cpi | ciclos médios/instrução (recíproco de IPC) |
| frequencyHz | ciclos/s por núcleo efetivo |
| cores | núcleos de capacidade equivalente, não apenas threads lógicas |
| parallelFraction | fração do trabalho paralelizável |
| overheadCycles | ciclos adicionais no caminho crítico |
| memoryBytes | tráfego agregado fora do custo CPI de computação |
| memoryBandwidthBytesPerSecond | banda agregada efetiva, bytes/s |
| deadlineSeconds | prazo, ex.: 1/60 para 60 FPS |

Trabalho agregado W = instructions × CPI. Caminho de computação acima
do ideal serial/paralelo: C = W × (1−p+p/cores) + overheadCycles.
Tcompute = C/f; Tmemory = bytes/banda. Retorna dois cenários:
`optimisticSeconds=max(Tcompute,Tmemory)` (sobreposição total) e
`noOverlapSeconds=Tcompute+Tmemory` (nenhuma sobreposição).
O prazo em ciclos por núcleo é f × deadlineSeconds; as margens com sinal
e `fitsModel` são calculadas nos dois cenários.

Não some tráfego de memória ao CPI se ele já inclui as mesmas esperas.
Os cenários não são garantias físicas: cache, dependências de instruções,
predição de desvios, SMT, frequência variável, latência, sistema
operacional, contenção e diferenças de IPC podem mudar o desempenho.
CPI fracionário representa média; ciclos fracionários são equivalentes
modelados, não contagem observada de pulsos.

## GPU: gpuBudget

| Campo | Unidade |
| --- | --- |
| operations | operações da mesma classe/precisão |
| lanes | unidades de execução equivalentes para essa classe |
| operationsPerLaneCycle | operações por lane por ciclo |
| frequencyHz | ciclos/s |
| utilization | fração efetiva da capacidade de computação |
| deviceBytes | tráfego da memória do dispositivo, bytes |
| memoryBandwidthBytesPerSecond | banda efetiva do dispositivo |
| transferBytes | bytes transferidos entre host e dispositivo |
| transferBandwidthBytesPerSecond | banda efetiva dessa transferência |
| launchSeconds | custo agregado de lançamento/sincronização |
| deadlineSeconds | prazo |

Throughput de pico P = lanes × operações/lane/ciclo × frequência.
Throughput efetivo = P × utilização. Tcompute = operations/throughput,
Tmemory = deviceBytes/banda e Ttransfer = transferBytes/banda de
transferência. Retorna intensidade aritmética (null sem tráfego),
gargalo do kernel, ciclos equivalentes e cenários de sobreposição
compute/memória. Lançamento e transferência se somam nos dois cenários
(sem sobreposição host/dispositivo). Para FMA, use convenção consistente de
uma ou duas operações em todas as entradas. A formulação é inspirada no
conceito público de roofline, não reproduz implementações externas.

Não simula warps, ondas, registradores, ocupação por bloco, caches, unidades
especializadas ou drivers. Nenhuma GPU foi detectada, medida ou utilizada
nesta entrega. A calibração requer medições do hardware selecionado.

## Concorrência: parallelSpeedup

`serialSeconds` (tempo de referência com um worker, positivo),
`parallelFraction`, `workers`, `overheadSeconds` (custo adicional
da configuração analisada). Lei de Amdahl:
T = T1 × (1−p+p/workers) + overhead. Retorna tempo ideal/modelado,
speedup T1/T, eficiência speedup/workers, overhead de empate e indicação
se é mais rápido que a referência. Não assume que todo código paraleliza.
Para escolher número de threads, compare configurações com overhead
medido ou estimado separadamente para cada quantidade de workers.

## Concorrência estrutural: scheduleTasks

Exemplo de entrada (durações podem ser ms, s ou ciclos na mesma unidade):

```json
{"version":1,"op":"scheduleTasks","args":[{"workers":2,"tasks":[
  {"id":"input","duration":"1","dependsOn":[],"resources":[]},
  {"id":"npc","duration":"4","dependsOn":["input"],"resources":[]},
  {"id":"physics","duration":"3","dependsOn":["input"],"resources":[]},
  {"id":"render","duration":"2","dependsOn":["npc","physics"],"resources":["mesh"]}
]}]}
```

Até 512 tarefas, identificadores ASCII únicos (1–64 caracteres:
letras, dígitos, ponto, sublinhado, hífen e dois-pontos). Cada tarefa tem
duração positiva, dependências conhecidas e até 32 recursos exclusivos
(ex.: mutex de uma estrutura). Dependências cíclicas, recursos repetidos,
identidades duplicadas e dependências ausentes são rejeitados.
A simulação não preemptiva escolhe tarefas prontas em ordem ASCII e o
menor worker livre; os recursos são adquiridos atomicamente no modelo.
Ela avança até a próxima conclusão sem discretizar o tempo.

Cota inferior = máximo entre caminho crítico do DAG, trabalho total/
workers e maior carga de um recurso exclusivo. O resultado apresenta
intervalos por worker, makespan, ocupação média, concorrência de pico e
diferença para a cota. Igualdade com a cota certifica a otimalidade
matemática *nesse modelo*; diferença positiva não prova que existe um
escalonamento melhor. A heurística não procura todas as permutações.

A operação detecta ciclos de dependências declaradas; não é detector de
data races, deadlocks de mutex reais ou comportamento da memória C++.
Não executa as tarefas nem representa prioridades, preempção, leitores
concorrentes ou recursos de capacidade maior que um.

## Ensaio reproduzível em C++17

```sh
g++ -std=c++17 -O2 -pthread native/performance/probe.cpp -o /tmp/geo-probe
/tmp/geo-probe 10000000 4
```

Três pares serial/paralelo, trabalho inteiro original independente,
checksum idêntico. O programa retorna JSONL com wallNs, tempo CPU do
processo (clock()) e, em Linux quando permitido, ciclos e instruções de
hardware da thread principal e threads descendentes via perf_event_open.
Contadores são crus, com enabledNs/runningNs para avaliar multiplexação;
se não estão disponíveis, raw é null e há diagnóstico. Não altera
configurações do sistema. Os dois contadores são abertos separadamente;
um CPI confiável exige verificar cobertura e multiplexação antes de
dividir ciclos por instruções. Fora de Linux, retorna contadores
indisponíveis, preservando o cronômetro portátil.

No executor de 29/12/2026, 10 milhões de iterações, quatro threads,
checksum 2537237583258301059 em todas as seis medições:

| Configuração | Tempos de parede (ms) | Mediana (ms) |
| --- | --- | --- |
| 1 worker | 61,669; 62,275; 64,776 | 62,275 |
| 4 workers | 44,092; 27,615; 44,199 | 44,092 |

A razão entre medianas foi aproximadamente 1,41× nesta carga e máquina.
Não é benchmark da VPS do titular. O kernel/executor retornou errno 2
para os dois contadores; ciclos e instruções físicos ficaram indisponíveis.
Não estimamos esses valores a partir do cronômetro.

## Exemplos e validação

`node examples/performance-report.mjs` gera relatórios JSON com todas
as quatro operações. Cenários hipotéticos: CPU 4 núcleos a 2,27 GHz,
CPI 2, 100 milhões de instruções, 90% paralelizável: 65,1 milhões de
ciclos no caminho de computação, ~28,68 ms com sobreposição; não cabe
em 16,67 ms. GPU hipotética de 2048 lanes: ~0,436 ms com sobreposição
para a carga de exemplo, não comparável diretamente à carga CPU.
Pipeline input/NPC/física/terreno/render: 12, 8 e 7 unidades de duração
para 1, 2 e 4 workers; para 4 workers a cota inferior de 7 é atingida.

Referências conceituais: G. M. Amdahl, *Validity of the Single Processor
Approach to Achieving Large Scale Computing Capabilities* (1967);
modelo Roofline (Williams, Waterman, Patterson, 2009); trabalho/span e
caminho crítico de grafos acíclicos. Fórmulas públicas, código próprio,
sem importar implementações de terceiros. A estrutura de contadores usa
a interface do sistema Linux, não uma biblioteca externa.

Base Git: 9fc102f824bb15d71ed4e852fff206ffd08f4799 (main).
Clone direto indisponível; todos os blobs recuperados via conector
foram conferidos pelos respectivos hashes Git. Antes da alteração,
`node --test` passou 385 testes. Novos testes: modelos, domínios, DAG,
invariantes de não sobreposição de recursos e paridade do probe C++.
Após a alteração: `node --test test/performance*.test.mjs` passou 10 testes;
`node --test` passou 395/395 (Node 24.24.0; g++ 14.2.0).
Os HTML autônomos anteriores não foram reconstruídos, pois as telas não
consomem estas operações. Não houve teste em navegador real nem em GPU.
Próximo passo: calibrar perfis por hardware real (CPU/GPU), importar
resultados de perf em JSON e comparar estimativas com medições em um
projeto Softdown, sem modificar ainda outros repositórios.

Continuação: [calibração automática com dados reais](hardware-calibration.md)
inclui perfil empírico por carga e concorrência, validação independente do
ajuste, PMU agrupada por thread e GPU OpenCL opcional.

Para comparar mecanismos nativos de sincronização, consulte também o
[laboratório C++17 × C++20](concurrency-lab.md).
