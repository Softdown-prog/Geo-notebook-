# GPU computacional virtual — etapa 3: memória de grupo e barreiras

Projeto original de Rodrigo Lopes (Softdown / Softload). Preserva LICENSE.md.
Base Git: 03edf3750a17c095e274fa974471fff2d399f086 (269 blobs conferidos).
Continuação de [etapa 1](virtual-gpu.md) e [etapa 2](virtual-gpu-v2.md).

## Decisão de arquitetura

O novo contrato declarativo kernel v2 adiciona cooperação dentro de grupos de
lanes lógicos. Executado pelo interpretador JS em CPU (avulso ou pool persistente),
sem hardware gráfico, bibliotecas externas ou dependências pagas. O contrato v1
continua executando o mesmo caminho independente por lane; o backend C++/SSE2 v1
foi preservado e rejeita explicitamente v2 nesta etapa. Não se trata de emulador
de um modelo específico de GPU.

A execução v2 é por instrução uniforme: uma instrução é aplicada a todas as lanes
ativas de um grupo antes da próxima; um grupo inteiro pertence a um único worker
real. Todos os grupos são isolados, os workers processam grupos disjuntos. Isso
implementa a semântica lógica de uma barreira sem uma espera física de threads por
lane. Não há comunicação entre grupos, desvio condicional, atomics, scatter,
corridas permitidas ou barreiras divergentes.

## Contrato de programa

O objeto v2 exige os campos exatos `version:2, registers, inputCount, outputCount,
localBanks, groupSize, instructions`. Limites do v1 continuam: até 64
registradores Float32, 16 entradas e 16 saídas, 256 instruções, 10 milhões de
lanes por despacho. 1–16 bancos locais, 1–1024 lanes por grupo. `groupSize` no
programa deve ser igual à opção de despacho. Cada banco aloca uma célula Float32
por lane do grupo; a célula pertence exclusivamente àquela lane na escrita.

| Instrução nova | Campos | Semântica |
|---|---|---|
| local_store | bank, src | todas as lanes ativas escrevem exclusivamente sua própria célula do banco |
| barrier | nenhum | publica os bancos escritos na fase para futuros leitores do grupo |
| local_load | bank, dst, offset | lê a célula da lane + offset (inteiro de -1023 a 1023); fora das lanes ativas, lê +0 |
| local_broadcast | bank, dst, edge | lê célula first ou last **ativa** do grupo, para todas as lanes |
| local_index | dst | índice relativo à primeira lane do grupo |
| group_index | dst | índice global do grupo |
| group_length | dst | quantidade de lanes ativas, inclusive cauda |

As operações v1 continuam disponíveis: load/store/const/index/add/sub/mul/div/
abs/sqrt/min/max. Todos os resultados de operações numéricas são arredondados por
Math.fround; overflow, divisão por zero e raiz negativa rejeitam a execução.
Saídas são globais por lane, cada buffer deve ser escrito uma vez. Não é
implementação de uma ISA física ou equivalência universal de ponto flutuante.

Validação estática acompanha bancos inicializados/publicados e bancos sujos
(escritos desde a última barreira). Rejeita leitura antes da primeira publicação,
leitura de banco sujo mesmo se anteriormente publicado, duas escritas ao mesmo
banco sem barreira, banco inválido e escrita pendente ao fim do programa. Pode ler
banco publicado A enquanto B está sujo; a barreira publica todos os bancos
pendentes. Escritas e leituras são uniformes; por construção não há dois
escritores na mesma célula. A ordem de instruções e verificação estática tornam
desnecessária uma segunda cópia para publicação. Registros e bancos são
reutilizados entre grupos, mas nenhuma leitura pode ocorrer antes da respectiva
inicialização e as células inativas são mascaradas. Grupo parcial não recebe
lanes fictícias nem escreve fora dos buffers. Não se aceitam entradas externas
SharedArrayBuffer (snapshot consistente).

## API e exemplo

```js
import {createVirtualGPUDevice} from '../src/virtual-gpu.mjs'
import {buildWorkgroupPrefixKernel,verifyIntegerGroupPrefixes} from '../src/virtual-gpu/collectives.mjs'
const data=Float32Array.of(2,3,5,7,11,13,17)
const groupSize=4
const kernel=buildWorkgroupPrefixKernel(groupSize)
const device=createVirtualGPUDevice()
try{
  await device.warmup()
  const r=await device.dispatch(kernel,[data],{size:data.length,groupSize})
  // prefixo reinicia em cada grupo: [2,5,10,17,11,24,41]
  console.log([...r.outputs[0]],r.report)
  console.log(verifyIntegerGroupPrefixes(data,r.outputs[0],groupSize,[0,1]))
}finally{await device.close()}
```

`buildWorkgroupPrefixKernel(groupSize,{broadcastTotal:true})` usa a mesma
soma acumulada inclusiva por duplicação da janela (distâncias 1,2,4,...), depois
difunde o total da última lane ativa. Exemplo anterior: [17,17,17,17,41,41,41].
É uma soma por grupo, não uma redução global/compactada; o total fica repetido em
todas as lanes. Complexidade de trabalho dessa escolha de algoritmo O(n log G),
G = tamanho do grupo; controle direto especializado é O(n). Arredondamentos
podem diferir de soma sequencial para números não inteiros. Conceitos públicos:
soma prefixada inclusiva por distância dobrada, memória local e barreira uniforme;
arquitetura e código próprios, sem reproduzir implementação externa.

`verifyIntegerGroupPrefixes` é referência independente para até 64 grupos de
entradas Float32 inteiras seguras: soma racional exata via núcleo existente e
compara o resultado inteiro representado pela saída. Diferencia arredondamento
real do ideal; não certifica programa arbitrário nem iguala ordem de soma
Float32 para entradas fracionárias. O antigo `verifyExactLanes` rejeita v2.
Os testes de ponto flutuante com frações usam controle independente da mesma
ordem por duplicação.

## Memória, sincronização e métricas

Buffers globais internos de entrada/saída: 4 * size * (inputCount + outputCount)
bytes. Registradores v2: 4 * registers * groupSize * usedWorkers. Bancos locais:
4 * localBanks * groupSize * usedWorkers. Um bloco ativo de memória local por
worker, reutilizado para cada grupo. A soma dos três entra no limite de memória
lógica de v1 (até 256 MiB), incluindo alocação completa do grupo parcial. Não é
limite global de RSS ou heaps de workers/inputs do chamador.

Relatório v2: localBanks, localMemoryBytes, localMemoryBytesPerGroup,
groupBarriers (=número de grupos * barreiras por programa), barrierLaneArrivals
(=size * barreiras por programa), localReadBytes/localWriteBytes (=4 bytes por
acesso lógico solicitado por lane ativa, inclusive leitura fora da faixa que
retorna 0), schedulingSemantics. As métricas globais de leituras/escritas
continuam separadas. instructionCount lógico conta uma instrução de barreira por
lane, não instrução física; o escalonador heurístico existente usa essa contagem.
Uma barreira é lógica, não syscall nem medição de spin/latência de hardware.

## Benchmark (CPU)

```sh
node examples/virtual-gpu-v3-report.mjs 500003 3 64
node --test test/virtual-gpu-v3.test.mjs
node --test
```

Executor AMD EPYC 9V74, Node 24.24.0, 9 unidades de concorrência disponíveis.
500.003 lanes, 7.813 grupos de 64 (último grupo de 35), três repetições por
configuração, ordem alternada. Entradas inteiras limitadas, referência direta
especializada sequencial. Medianas em ms incluem validação, buffers, snapshot,
despacho e execução; aquecimento pool separado (56,64 ms). Resultados não são
medição da VPS do titular; times dependem de hardware e carga.

| Carga | Direta JS | Novos 4 workers | Pool 1 | Pool 2 | Pool 4 | Auto |
|---|---:|---:|---:|---:|---:|---:|
| Prefixo por grupo | 1,25 | 95,79 | 49,54 | 34,87 | 20,21 | 20,35 |
| Soma e difusão | 1,17 | 80,74 | 47,55 | 40,30 | 26,62 | 24,97 |
| Stencil vizinhos (grupo) | 1,10 | 63,22 | 20,21 | 14,64 | 14,09 | 14,75 |

Pool 4 versus pool 1: 2,45× no prefixo, 1,79× na soma/difusão e 1,43× no
stencil; pool 4 versus workers novos 4: 4,74×, 3,03×, 4,49× respectivamente.
No prefixo, 54.691 barreiras de grupo lógicas/3.500.021 participações de lanes,
3.000.018 operações aritméticas e ~24,74 M lanes/s em pool 4. 1 KiB de bancos
locais efetivamente alocados/reutilizados em 4 workers (256 bytes por grupo).
A referência direta é mais rápida em todas as cargas e não tem o overhead e
trabalho do programa genérico. O objetivo desta etapa é funcionalidade,
semântica determinística e cooperação, não velocidade superior a código direto.

Os hashes SHA-256 das saídas completas coincidiram com as referências em todos
os modos/repetições. Para prefixo e soma/difusão, referência racional também
conferiu 3 grupos (163 lanes: primeiro, meio, cauda) por modo, sem divergência.
Dados completos: [virtual-gpu-v3-report.json](virtual-gpu-v3-report.json).

## Limites e próximos passos

O backend C++ SIMD continua v1 (lanes independentes); não houve medição nativa
de v2. Próximo incremento: backend nativo para o contrato v2, blocos vetorizados
e redução hierárquica em dois despachos independentes (total global), com
comparação exata e limites de memória. Condicionais, atomics, memória global
partilhada entre grupos, rasterização, drivers e simulação de latência/cache
físicas continuam fora do escopo. Nenhuma capacidade adicional de hardware é
criada. 

Validação da entrega: 11 novos testes direcionados aprovados, incluindo
limites, caudas, isolamento, fases inválidas, paridade dos workers, recuperação
após falha e precisão. Suíte completa 447/447 sem falhas.
