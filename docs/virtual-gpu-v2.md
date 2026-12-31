# GPU computacional virtual — etapa 2 (CPU)

Projeto original de Rodrigo Lopes — Softdown / Softload, sujeito a LICENSE.md.
Base Git: fa92655e6cacac2488d376e6aaa6a46e735357f9 (main).
Os 259 blobs da base foram conferidos por hash antes da alteração.
O contrato de kernel v1 e o modo de despacho avulso foram preservados.

## Decisões

1. Workers Node persistentes em dispositivo dedicado. Um dispositivo processa um despacho por vez, recusa despacho concorrente e pode ser aquecido e fechado explicitamente. Workers ociosos não impedem a saída do Node; usar `close()` mesmo assim para liberar recursos. Se uma execução de kernel falhar, todos os intervalos terminam antes da rejeição e o pool pode ser reutilizado. Um worker encerrado inesperadamente pode ser recriado no próximo despacho.
2. Heurística determinística inicial baseada em `size * instructionCount`: abaixo de 2 milhões, 1 worker; de 2 a menos de 12 milhões, 2; a partir de 12 milhões, 4. Limitada ao número de grupos e máximo configurado/concorrência disponível. Não é um estimador de ciclos físicos nem escolhe sempre a configuração mais rápida. A escolha explícita continua disponível.
3. Backend binário externo C++17 original, acionado sem shell por caminho executável confiável fornecido pelo chamador. O compilador é opcional. O subconjunto inicial suporta load/store/const/index/add/sub/mul. Outras instruções são rejeitadas explicitamente, podendo ser executadas pelo interpretador JS original. Sem compilação de código arbitrário do kernel, sem dependências gráficas.
4. SIMD SSE2 em x86 com compilador que disponibiliza SSE2: quatro lanes Float32 por vetor físico de 128 bits, com cauda escalar de cada grupo. Compilação portátil escalar quando SSE2 não estiver disponível, e modo explícito `GEO_VGPU_FORCE_SCALAR`. Sem exigência de AVX, sem FMA e sem fast-math. Não é uma GPU física.

## API persistente

```js
import {createVirtualGPUDevice} from '../src/virtual-gpu.mjs'
const d=createVirtualGPUDevice({maxWorkers:4})
try{
  await d.warmup()
  const result=await d.dispatch(kernel, inputs, {size:inputs[0].length,groupSize:64})
  console.log(result.report.scheduler, result.report.usedWorkers)
  // Para forçar um modo: {size: ..., workers: 1} ou 2/4, até o máximo.
} finally { await d.close() }
```

O objeto usa o mesmo kernel declarativo v1 documentado em [virtual-gpu.md](virtual-gpu.md).
O modo avulso `dispatchVirtualGPU` mantém seu contrato numérico original; relatórios incluem scheduler e ciclo de vida. O pool só cria workers no aquecimento ou quando um despacho paralelo precisa deles. Cada worker executa intervalos disjuntos; a execução serial não requer criar worker. A limitação de memória lógica da v1 permanece por despacho; pilhas/isolate overhead não entram nesse orçamento. Sem compartilhamento entre dispositivos ou garantia de orçamento RSS global.

## API C++ opcional (CPU somente)

```sh
g++ -O3 -std=c++17 -fno-fast-math -ffp-contract=off native/virtual-gpu/main.cpp -o /tmp/geo-vgpu
# Controle escalar:
g++ -O3 -std=c++17 -fno-fast-math -ffp-contract=off -DGEO_VGPU_FORCE_SCALAR native/virtual-gpu/main.cpp -o /tmp/geo-vgpu-scalar
```

```js
import {dispatchNativeVirtualGPU} from '../src/virtual-gpu/native.mjs'
const r=await dispatchNativeVirtualGPU('/tmp/geo-vgpu', kernel, inputs, {
  size:inputs[0].length, groupSize:64
})
console.log(r.report.simdWidth, r.report.simdLanes, r.report.scalarLanes)
```

Protocolo binário little-endian: magic 0x3156474e; 7 palavras de configuração (size, groupSize, registers, inputCount, outputCount, instructionCount, memoryLimitBytes), quatro palavras u32 por instrução e buffers Float32 contíguos por entrada. Saída: magic, size, outputCount, simdWidth, simdLanes, seguidos pelos buffers de saída. Validação independente em C++ de limites, fluxo de registradores, opcodes, saída única, entradas finitas e overflow. Envio e recepção limitados pelo contrato, timeout padrão 120 s, erro/saída parcial não retorna dados. Aritmética IEEE Float32 com arredondamento nearest-even e gradual underflow em SSE2. O escalar portátil também exige IEEE Float32; paridade foi testada no executor x86-64, não universalmente em outros compiladores/arquiteturas. Sem divisão/min/max/abs/sqrt no modo nativo nesta fase. Não é integração Node-API; abre processo por despacho e copia buffers pelo pipe. Orçamento de memória é lógico interno, não contabiliza o RSS e todas as cópias de transporte.

## Benchmark medido

```sh
node examples/virtual-gpu-v2-report.mjs 500000 3
node --test test/virtual-gpu-v2.test.mjs test/virtual-gpu-native.test.mjs
node --test
```

O benchmark compila os dois binários em diretório temporário e os remove. Os mesmos três kernels/programas e controles diretos da v1 ficam em `examples/virtual-gpu-workloads.mjs`. 500.000 lanes por despacho, grupo 64, três repetições por configuração e aquecimento. Medição na mesma campanha (alternância de ordem), em AMD EPYC 9V74, Node 24.24.0, 9 unidades de concorrência disponíveis. Não é medição da VPS do titular. Pool aquecido: 94,46 ms uma vez, fora das medianas persistentes; os modos nativos incluem setup, lançamento do processo, pipes e decode; todos incluem execução. A referência direta inclui alocação de saída, sem custo genérico. Apenas aritmética lógica, não contadores físicos de hardware.

| Carga | CPU direta JS | VM nova 4 | Pool 1 | Pool 2 | Pool 4 | Auto | C++ escalar | C++ SSE2 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Soma | 7,38 | 102,69 | 40,56 | 35,45 | 29,50 | 35,47 | 49,09 | 38,89 |
| Afim 3D | 12,75 | 175,64 | 187,65 | 179,72 | 88,39 | 91,52 | 118,74 | 70,86 |
| 48 M operações | 100,81 | 309,55 | 496,05 | 491,07 | 286,41 | 285,45 | 191,76 | 64,36 |

Tempos em ms, medianas. Na carga intensiva: 4,81× C++ SSE2 versus VM com novos quatro workers, 2,98× contra C++ escalar, 1,57× contra referência direta JS. ~745,8 M operações aritméticas lógicas/s. Pool persistente de 4: ganho de 3,48× na soma; 1,99× em afim e 1,08× na carga intensiva versus VM com novos quatro workers. O modo auto escolheu 2, 4, 4 trabalhadores nas três cargas; não venceu todos os modos. CPU direta ainda vence soma e afim, e overheads de processo/IPC continuam relevantes. Não há garantia de aceleração geral. Todos os hashes de saída de todos os modos e repetições coincidiram com o controle direto. Relatório completo: [virtual-gpu-v2-report.json](virtual-gpu-v2-report.json).

Validação direcionada inclui ciclo de vida, serial automático, limites, recusa de concorrência, recuperação após falha, paridade de bytes escalar/SSE2/JS, caudas, zeros negativos e subnormais, overflow e protocolo truncado. Ainda não foram implementados memória local compartilhada entre lanes, barreiras de workgroup, múltiplos processos nativos persistentes, driver gráfico ou rasterização. Próxima etapa: semântica de memória local por grupo e barreiras, sem alterar os programas v1; posteriormente calibrar seleção de backend/worker por hardware e tamanho. O dispositivo não cria hardware adicional.

Resultado da validação: 5 novos testes direcionados aprovados (incluindo as duas
compilações C++); suíte completa 436/436. O comando de benchmark v1 também foi
reexecutado com 1024 lanes e três repetições para verificar a compatibilidade do
exemplo compartilhado.
