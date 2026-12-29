# Geo Notebook — calibração automática de hardware

Projeto de Rodrigo Lopes (Softdown / Softload). [Licença](../LICENSE.md).
Continuação da branch `feature/performance-cpu-gpu-concurrency`, base
`fbdd7f639ea0605f3f413a156b4cd4c4c7dadccf` (PR #6).

## Decisão de arquitetura

O núcleo racional ECMAScript continua independente do ambiente. As operações
`calibratePerformance` e `predictCalibrated` recebem JSON e não acessam
o hardware, arquivos, rede nem comandos. Os coletores opcionais C++17
medem cargas reproduzíveis e um script Node compila esses coletores em
diretório temporário, executa a campanha, valida checksums e monta o perfil.
Nenhuma biblioteca externa substitui o núcleo. O coletor GPU usa somente
a ABI padrão OpenCL 1.2 de um driver/runtime **já instalado** no Linux,
via carregamento dinâmico; não baixa SDKs, drivers ou bibliotecas.
O código das cargas é original. Não há requisito de AVX.

```sh
# Node 24 e g++ com suporte C++17; não exige root
node examples/hardware-calibration.mjs > hardware-profile.json
# Número máximo de workers e fator inteiro de escala (1–4):
node examples/hardware-calibration.mjs 4 1 > vps-profile.json
```

O script usa por padrão até 16 CPUs lógicas acessíveis e testa 1, 2, 4, 8,
etc., inclusive o limite solicitado. CXX substitui g++. Metadados incluem
arquitetura, modelo CPU, paralelismo disponível, compilador, configuração,
timestamp, amostras originais, estado GPU, status PMU, checksums e resultado.
Não força privilégios nem muda configuração do sistema.

## Coletas CPU

Cada configuração tem cinco amostras de treino e três amostras de
validação, com 50% mais trabalho na validação. A ordem de workers alterna
para reduzir viés temporal. A execução inclui criação/junção das threads
e custo de preparação dos contadores, mas não alocação de vetores nem
validação dos resultados. Não promete eliminar ruído, interferência
do SO, virtualização ou efeitos térmicos.

| Carga | Unidade |
| --- | --- |
| compute | iterações independentes de mistura inteira modular |
| copy | bytes lógicos (oito lidos + oito escritos por item) |
| mutex | incrementos protegidos por um único mutex compartilhado |

O checksum deve ser idêntico para a mesma carga e tamanho independentemente
de workers; a cópia é conferida elemento a elemento e o mutex contra o
total esperado. A cópia usa vetores preparados antes do cronômetro;
pode acertar caches, portanto taxa de bytes lógicos **não é** uma medição
isolada de largura de banda DRAM.

Em Linux, cada thread tenta abrir um grupo PMU de ciclos de CPU e
instruções de usuário via `perf_event_open`. O grupo é medido no mesmo
intervalo e os contadores das threads são somados somente se todos têm
cobertura integral (time_enabled = time_running), leituras positivas e
grupo completo. Sem cobertura, permissão ou interface, os campos são
null. pmuErrno é o errno do sistema (0 também pode significar grupo
incompleto, multiplexado ou plataforma sem suporte). Não convertemos
cronômetro ou frequência nominal em contagem física.

Em x86 GCC, quando CPUID anuncia RDTSCP e TSC invariante, a sonda mede
ticks do relógio de referência ao redor da carga. Só conserva resultado
positivo com AUX igual nos dois extremos. É um relógio de referência
possivelmente virtualizado, **não ciclos reais do núcleo**, não tempo
CPU agregado entre threads e não frequência instantânea de execução.
A taxa referenceTickHz é ticks/duração de parede; o cronômetro engloba
pequena sobrecarga adicional. Ausência de qualquer contador não impede
a calibração por tempo de parede.

## Coleta GPU

`native/performance/gpu-opencl.cpp` procura plataformas e dispositivos
explicitamente do tipo GPU (não aceita CPU OpenCL). Usa kernels próprios:
copy (8 bytes lógicos por item) e mix (32 rodadas de mistura inteira por
item). O tempo usado na calibração é a duração do **evento GPU** do
kernel, não o tempo de parede da CPU: o campo comum wallNs denota essa
duração quando backend=gpu. O tempo de submissão/sincronização e os tempos
de escrita e leitura host-dispositivo são reportados separadamente.
O resultado de cada kernel é conferido item a item por C++ antes de aceitar
a medição. reportedMaxClockMHz é metadado do dispositivo, não clock
medido. OpenCL não disponibiliza ciclos físicos universais; campos
cycles/instructions permanecem null. Não estima esses ciclos por MHz.

O código seleciona a primeira GPU OpenCL encontrada; outros backends
(CUDA, Vulkan, Metal), escolha de dispositivo e contadores proprietários
ficam para incrementos futuros. Fora de Linux, retorna unsupported_platform.
Se não houver runtime, plataforma ou GPU, retorna unavailable com o motivo.
Erro de execução retorna failed no relatório, sem inventar medições
nem substituir GPU por CPU. Não houve GPU exposta neste executor.

## Contrato JSON v1

`calibratePerformance` recebe `{"samples":[...]}`. Cada amostra tem
exatamente os campos backend (cpu/gpu), workload (cpu: compute/copy/mutex;
gpu: copy/mix), workers (1–64; GPU=1 fila), phase (train/holdout),
units, wallNs, cycles, instructions e referenceTicks.
Quantidades observadas são strings inteiras positivas até uint64; os
contadores são null se indisponíveis. Ciclos e instruções são aceitos
em par, e o backend GPU não aceita contadores físicos nem TSC nesta
versão. Cada conjunto hardware/workload/workers requer pelo menos três
amostras de treino; o chamador deve fornecer amostras de um único hardware
e campanha, porque o núcleo não autentica a origem dos dados.

Taxa = units × 10^9 / wallNs. O perfil usa a mediana das taxas de treino
e retorna dispersão min/max, speedup relativo à taxa de 1 worker e
eficiência speedup/workers, além de ciclos/instruções por unidade e CPI
se houver PMU pareada. Medianas de CPI vêm das razões por amostra, não
da divisão de medianas de contadores. O tempo previsto para uma nova
entrada é units × 10^9 / taxa, sem usar dados de validação no ajuste.

A validação calcula erro relativo absoluto de cada amostra holdout
contra a previsão. Uma configuração só é candidata se houver no mínimo
três amostras holdout, mediana do erro ≤ 20% e máximo ≤ 50%. São limites
heurísticos explícitos deste incremento, não garantias; a escolha entre
candidatos usa maior taxa de treino. Se nenhuma configuração passa, validatedProfileWorkers é null.
O candidato para previsão (validatedProfileWorkers) não equivale a uma
recomendação de paralelismo: recommendedWorkers só é preenchido quando
o perfil serial também passa na validação e a escolha é serial ou supera
a taxa serial no treino e na mediana holdout. Para GPU, workers=1 é apenas
uma fila, não uma comparação entre CPU e GPU. O campo fastestTrainingWorkers informa
a configuração mais rápida no treino mesmo que reprovada na validação.
A avaliação de uma escolha final em novos workloads continua necessária.

`predictCalibrated` recebe `{"units":"1000000","ratePerSecond":"200000000","deadlineNs":"16666667"}`
e retorna predictedNs = "5000000", margem = "11666667" e fitsModel=true.
Copie ratePerSecond de um perfil validado com o mesmo hardware,
workload, workers e tamanho comparável. Não se trata de garantia de FPS.
Os campos racionais seguem o contrato original; verified significa
que a aritmética foi conferida, não autenticidade dos dados ou prova
de desempenho real em qualquer código.

## Reprodução e testes

```sh
node --test test/performance-calibration*.test.mjs
node --test
```

Os testes cobrem outliers, medianas exatas, dados de validação separados,
contadores ausentes e pareados, previsão fracionária, rejeição de uma
configuração rápida mas imprecisa, domínios inválidos e sondas C++ com
checksums. O teste OpenCL roda a sonda e verifica ausência de plataforma
ou resultados reais caso exista GPU. A execução com dispositivo físico
ainda precisa ser comprovada em computador com GPU disponível.

Referências conceituais: mediana amostral, taxa de processamento e erro
relativo absoluto; interfaces Linux perf_event_open, x86 CPUID/RDTSCP e
ABI pública OpenCL 1.2. Nenhum código de terceiros copiado.

## Campanha de 29/12/2026 — resultado observado

[Observações brutas e perfis recalculáveis](hardware-calibration-evidence.json).
Executor Linux x64, AMD EPYC 9V74; nove CPUs lógicas visíveis/disponíveis,
g++ 14.2.0, Node 24.24.0. Não é a VPS ou o PC do titular. Uma campanha
dedicada, após os testes anteriores, coletou 120 amostras: 75 de treino e
45 holdout, 3 cargas, 5 configurações (1, 2, 4, 8 e 9 workers).
Todos os seis grupos carga/tamanho mantiveram checksum consistente.

| Carga | Workers | Mediana da taxa | Speedup vs treino serial | Erro mediano holdout |
| --- | ---: | ---: | ---: | ---: |
| compute | 1 | 83,91 milhões iterações/s | 1,00× | 4,0% |
| compute | 2 | 127,15 milhões iterações/s | 1,52× | 9,3% |
| compute | 4 | 195,89 milhões iterações/s | 2,33× | 13,8% |
| compute | 8 | 289,82 milhões iterações/s | 3,45× | 8,8% |
| compute | 9 | 243,06 milhões iterações/s | 2,90× | 28,4% |
| copy | 1 | 17,52 GB/s lógicos | 1,00× | 28,2% |
| copy | 2 | 25,96 GB/s lógicos | 1,48× | 6,0% |
| mutex | 1 | 124,55 milhões incrementos/s | 1,00× | 23,4% |
| mutex | 9 | 39,87 milhões incrementos/s | 0,32× | 9,2% |

Conclusão: 8 workers recomendados **apenas para a carga compute desta
campanha**, com max erro 11,7%; 9 workers reprovam a validação.
A cópia com 2 workers aceita previsão mas sua referência serial não passa
no critério de erro; mutex apresenta melhor taxa no serial, porém a
referência serial não está validada. Portanto não há recomendação
automática de paralelismo para essas duas cargas. Os demais perfis
continuam disponíveis no JSON para análise.

118 de 120 amostras têm ticks de referência TSC (taxas próximas de 2,596
bilhões de ticks/s nas cargas longas). PMU: 0/120 amostras físicas válidas
(errno 2). GPU: no_opencl_platform; zero amostras GPU. Não houve CPI
de hardware, ciclos físicos de CPU/GPU nem benchmark GPU medidos.
A taxa de referência TSC não substitui o clock do núcleo.

Verificação final: 10 novos testes de calibração (incluindo sondas nativas),
`node --test`: 405 aprovados, zero falhas/skip; antes deste incremento,
395 testes. O perfil de evidência foi recalculado a partir das amostras
brutas e comparado exatamente com o resultado salvo. Não foram
reconstruídos os demos HTML autônomos, que não usam estas operações.
