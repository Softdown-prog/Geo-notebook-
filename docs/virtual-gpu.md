# GPU computacional virtual — versão 1 (CPU)

Projeto original de Rodrigo Lopes — Softdown / Softload, sujeito a LICENSE.md.
Base Git: cb656612ebd705754287d00f20dd18dcd97ecf8b (main). Snapshot de 251 arquivos verificados por hash de blob Git, recuperado através do conector GitHub; nenhuma alteração nos módulos existentes.

## Decisão de arquitetura

Implementação própria em JavaScript ESM (Node 24), em continuidade com o núcleo atual. O dispositivo é **uma máquina virtual de computação por dados**, não um driver, uma emulação de GPU comercial, uma GPU física, nem um simulador de ciclos de hardware. Executa um programa finito de instruções por unidade lógica usando apenas CPU. Usa Float32 para simular o armazenamento numérico de registradores e buffers; o núcleo racional existente é uma referência independente de aritmética ideal, não o backend de execução Float32.

- `src/virtual-gpu/kernel.mjs`: validação estática, interpretador e execução por grupos.
- `src/virtual-gpu.mjs`: API de despacho, orçamento lógico, snapshot de entradas, partição e relatório.
- `src/virtual-gpu/worker.mjs`: worker de CPU para intervalo exclusivo de grupos.
- `src/virtual-gpu/exact-check.mjs`: verificação de amostras via operações de frações do núcleo original.
- `test/virtual-gpu.test.mjs`: testes de contratos, cálculo, paridade paralela, arredondamento e falhas.
- `examples/virtual-gpu-report.mjs` e `docs/virtual-gpu-report.json`: ensaio reproduzível e dados medidos.

Sem bibliotecas externas; apenas ECMAScript/Node (Float32Array, Math.fround, SharedArrayBuffer, worker_threads, os, crypto, perf_hooks). Conceitos matemáticos públicos empregados: soma e produto vetorial por componentes, transformação afim, arredondamento binário e aritmética racional. Nenhuma arquitetura ou implementação externa de GPU foi reproduzida.

## API

```js
import {dispatchVirtualGPU} from '../src/virtual-gpu.mjs'
import {verifyExactLanes} from '../src/virtual-gpu/exact-check.mjs'

const kernel = {
  version: 1, registers: 3, inputCount: 2, outputCount: 1,
  instructions: [
    {op:'load', dst:0, buffer:0},
    {op:'load', dst:1, buffer:1},
    {op:'add', dst:2, a:0, b:1},
    {op:'store', src:2, buffer:0}
  ]
}
const inputs = [Float32Array.of(1,2,3), Float32Array.of(10,20,30)]
const {outputs, report} = await dispatchVirtualGPU(kernel, inputs, {
  size:3, groupSize:64, workers:1
})
// outputs[0] = Float32Array [11,22,33]
console.log(report, verifyExactLanes(kernel, inputs, outputs, [0,1,2]))
```

Registro e buffer são índices inteiros base zero. Cada lane executa a mesma sequência e lê/escreve exclusivamente seu próprio índice. Cada saída deve ser escrita exatamente uma vez; registradores devem ser inicializados antes da leitura. `index` retorna o índice global lógico; `const` escreve constante numérica; `load` e `store` acessam buffers; operações binárias `add,sub,mul,div,min,max` usam registradores a/b; unárias `abs,sqrt` usam src. Todas arredondam seu destino a Float32 por Math.fround após a operação ECMAScript. Não é alegada equivalência bit a bit com uma ISA de GPU física, FMA ou modo de subnormais específico. Divisão por zero, raiz negativa e resultado não finito abortam o despacho. Underflow/arredondamento Float32 são permitidos, inclusive zeros com sinal.

Até 64 registradores, 256 instruções, 16 entradas e 16 saídas, 10 milhões de lanes por despacho, 1–1024 lanes por grupo e até min(32, availableParallelism) workers. Grupos incompletos não realizam escritas fora do intervalo. Workers recebem intervalos contíguos de grupos, independentes e disjuntos; nenhum estado global de registradores é compartilhado. Entradas Float32 são copiadas para buffers compartilhados internos antes da execução; entrada compartilhada externa é rejeitada. Saídas só retornam após todos os workers terminarem. Na falha não retorna saída parcial. Não há execução de código arbitrário no kernel.

Orçamento máximo configurável de 256 MiB para **buffers lógicos internos e registradores**, não para RSS total; heaps/overhead dos workers, entradas fornecidas pelo chamador, estruturas JS e processo não estão incluídos. O relatório separa setup, execução, total, quantidade de instruções/aritmética, tráfego lógico (não banda física), grupos, lanes ativos/padding e workers reais. `status: executed` significa execução concluída, não certificação matemática. A execução por grupos é uma partição de tarefas, não execução SIMD física; não há divergência, barreiras, memória local de workgroup, cache, branches, texturas, drivers, rasterização ou pixels nesta fase.

A referência ideal usa o valor racional exato de cada Float32 recebido, incluindo subnormais. Compara saídas amostradas com os resultados ideais calculados por BigInt; resultados distintos podem ser arredondamentos legítimos. Não simula arredondamento intermediário da máquina virtual, não verifica universalmente todas as lanes, não aceita sqrt e limita intermediários a 2048 bits, até 4096 amostras. Uma verificação ideal pode falhar mesmo para execução Float32 válida (por exemplo, divisão racional por zero em expressão arredondada). A paridade byte a byte com referência de Float32 independente é uma checagem separada.

## Medições de CPU e resultados

```sh
node --test test/virtual-gpu.test.mjs
node examples/virtual-gpu-report.mjs 500000 3
node --test
```

Executor de 31/12/2026, Node 24.24.0, AMD EPYC 9V74, 9 unidades de concorrência disponíveis ao processo. Não é medição da VPS do titular. 500.000 lanes por execução, grupo de 64, três repetições por configuração após aquecimento. Medianas de parede incluem validação, alocação, snapshot e início/fim dos workers (fresh workers); hash fora do tempo. Referência CPU direta inclui sua própria alocação de saída, mas não o overhead genérico do interpretador. Todos os hashes SHA-256 das saídas das três cargas em cada modo coincidiram com a referência direta. Verificação racional em três amostras dos kernels soma e transformação afim = igual ao ideal em todos os modos (carga intensiva apenas referência Float32).

| Carga | Aritmética por despacho | CPU direta | VM 1 worker | VM 2 workers | VM 4 workers |
|---|---:|---:|---:|---:|---:|
| Soma vetorial | 500.000 | 6,81 ms | 44,49 ms | 88,67 ms | 87,72 ms |
| Transformação afim 3D | 9.000.000 | 23,62 ms | 151,44 ms | 234,51 ms | 185,82 ms |
| 48 iterações mul+add | 48.000.000 | 102,50 ms | 473,80 ms | 534,57 ms | 334,23 ms |

Na carga intensiva, VM 4 workers: 1,418× contra VM serial, 143,6 milhões de operações aritméticas lógicas/s. A VM fica atrás do loop direto em todas as cargas; o paralelismo compensa parte do custo apenas na carga mais intensiva. Não são FLOPS de uma GPU física, nem taxa de instruções CPU. Não existe aceleração grátis por virtualização. As medições são sensíveis ao ambiente; os dados completos incluem amostras, setup/execução agregado por configuração, hashes e contagens.

Próximos incrementos sugeridos: pool persistente de workers, comparação de despachante serial/paralelo por tamanho, backend nativo original CPU SIMD opcional, instruções condicionais com semântica explícita, memória local e barreiras com limites. Um futuro renderizador pode consumir a mesma infraestrutura, mas é um escopo distinto e ainda não implementado.

Validação da entrega: suíte original 422/422; 9 novos testes direcionados
passaram; suíte completa após implementação 431/431 (sem instalação de pacotes).
