# Geo Notebook — Caderno Geométrico

**Projeto original de Rodrigo Lopes — Softdown / Softload.**  
**Registro de início do projeto: 27/12/2026 (horário de Brasília).**

## Objetivo

Desenvolver, do zero, um caderno digital de cálculos, construções geométricas e verificação matemática. O Geo Notebook deverá fornecer a pessoas e agentes de inteligência artificial uma ferramenta independente para consultar operações matemáticas, verificar restrições e registrar resultados de forma reproduzível.

O projeto será construído com código e arquitetura próprios, sem reproduzir implementações de terceiros. Os fundamentos matemáticos serão estudados a partir de conhecimentos clássicos, referências públicas e conceitos de domínio público.

## Proposta inicial

- **Aritmética:** inteiros, frações, operações básicas e cálculo exato.
- **Geometria:** pontos, segmentos, retas, ângulos, círculos, triângulos e suas relações.
- **Caderno de cálculo:** páginas com dados de entrada, operações, fórmulas, figuras, resultados e histórico.
- **Verificação:** regras explícitas, validação de etapas e relatórios que distingam cálculos verificados de hipóteses não demonstradas.
- **Integração com agentes:** contratos estruturados para consultar o núcleo matemático e receber resultados verificáveis.
- **Aplicações:** proporções, escalas, dimensões, áreas, volumes e restrições geométricas na criação de assets e jogos.

## Arquitetura proposta

A interface do caderno será separada do núcleo matemático. Agentes podem sugerir hipóteses e solicitar cálculos; o núcleo verifica as operações pelas regras implementadas, sem depender da resposta de um modelo de IA.

O primeiro incremento reúne aritmética, expressões afins, geometria elementar e o contrato de verificação. Verificação formal de demonstrações será uma etapa posterior; o projeto não possui, neste momento, um demonstrador de teoremas implementado.

## Status

Núcleo experimental v1. Execute `node --test` na raiz com Node 24, sem instalação de pacotes. Consulte [arquitetura, operações e próximos passos](docs/nucleo.md).

## Geometria 3D e triagem de malhas

[Contatos contínuos e navegação em terrenos](docs/continuous-terrain.md) incluem seleção de pares por caixas varridas, autointerseções no movimento, índice de chunks por workers e trajetórias 3D. Execute `node examples/continuous-terrain-report.mjs`.

[Ligação orientada, normais suaves e deformação contínua](docs/rig-maps-3d.md) adicionam certificados intervalares, OBJ com normais e operações exatas de coordenadas de mapas (projeção, tiles, chunks e altura de terreno). Execute `node examples/rig-maps-report.mjs` para reproduzir os ensaios.

[Arcos e skinning](docs/skinning-3d.md) adicionam deformação por pesos dos ossos, amostras articuladas, exportação JSON/OBJ e triagem pelo worker. Execute `node examples/rig-report.mjs` para reproduzir os novos ensaios.

[Movimento contínuo, esqueletos e memória](docs/motion-3d.md) integra testes de colisão entre quadros, articulações e admissão de workers. Execute `node examples/motion-report.mjs` para os ensaios de 100 mil triângulos.

[Fila 3D por blocos](docs/queue-3d.md) com workers determinísticos, agente local, checkpoints e colisões entre peças. Execute `node examples/organic-report.mjs` para reproduzir o ensaio articulado.

[Matrizes 4×4, autointerseções e normais](docs/render-3d.md) integram a segunda etapa. A CLI usa renderCheck. Execute `node examples/surface-report.mjs` para reproduzir os testes com toros.

[Operações, formatos e testes](docs/geometria-3d.md) cobrem vetores,
determinantes, tetraedros e superfícies triangulares orientadas.
Execute `node examples/mesh-check.mjs examples/meshes/box.obj examples/meshes/crystal.obj`
para obter um relatório JSON por modelo antes do render.

## Geometria procedural de assets (TypeScript e C++17)

[Receitas determinísticas, lofts fechados, contornos côncavos, perfis radiais e exportação JSON/OBJ](docs/procedural-assets.md).
Exemplos de coluna, chifre orgânico e extrusão côncava em examples/procedural/.
Execute `node examples/procedural/report.mjs` para ensaiar a paridade nativa e os workers.

## Comparação exata e simbólica de radicais

- [Guia de recursos matemáticos](docs/matematica/recursos.md)
- [Comparação exata e separação de somas de raízes](docs/matematica/radicais.md)
- [Etapa 2 — padrões de momentos, busca em lote e limites algébricos](docs/matematica/radicais-etapa2.md)
- [Etapa 3 — cancelamento adaptativo de momentos, certificados portáveis e comparação de desempenho](docs/matematica/radicais-etapa3.md)
- [Etapa 4 — base decimal simbólica até um milhão de dígitos nos ensaios](docs/matematica/radicais-etapa4.md)
- [Etapa 5 — bases distintas, potências esparsas e escala de um trilhão de dígitos](docs/matematica/radicais-etapa5.md)
- [Etapa 6 — magnitude certificada da diferença multibase](docs/matematica/radicais-etapa6.md)

O comparador inclui certificados de sinal, orçamento
de precisão e busca exaustiva de separação mínima em domínios finitos.
Execute `node experiments/radical-separation.mjs 20 3 128` para reproduzir a busca.
O segundo experimento amplia a busca para 400 mil multiconjuntos por instância.
Execute `node experiments/radical-separation-report.mjs` para reproduzir os novos dados.
A terceira etapa acrescenta cotas dirigidas e um verificador independente em Python; execute `node --test test/moment-sign.test.mjs` e `node experiments/radical-separation-moment-report.mjs` (Node 24 + Python 3).
Os comparadores retornam um sinal certificado quando conseguem separar as cotas, ou `inconclusive` quando o orçamento não é suficiente. A forma simbólica é destinada a entradas estruturadas, sem materializar todos os dígitos.

## Física de projéteis virtuais

[Calculadora de trajetórias, vento, arrasto, rebote e contatos contínuos](docs/jogos/projeteis.md). Abra o [laboratório 2D autônomo](examples/projectile-lab/standalone.html) no navegador ou execute node examples/projectile-report.mjs. O núcleo também oferece processamento determinístico em lote para cálculos independentes.

## Motor de física de contatos 3D

[Colisões contínuas de esferas e superfícies triangulares móveis,
impulsos simultâneos e avanço de cenas por eventos](docs/jogos/contatos-fisica.md).
Cálculos determinísticos com frações e certificados; execute
`node examples/physics-contacts-report.mjs` para reproduzir os experimentos.

## Dinâmica de corpos rígidos, saltos, voo e montanha-russa virtual

[Dinâmica aproximada, atrito, torque, rotação, saltos exatos, voo e aerodinâmica de vias virtuais](docs/jogos/dinamica-fisica.md).
Grade espacial para milhares de corpos esféricos e fila de workers determinísticos.
Execute `node examples/game-dynamics-report.mjs` para reproduzir os ensaios.

## Motor de decisão de NPC

Protótipo com necessidades, intenções, orçamento e trajetórias verificadas
pelo núcleo matemático, incluindo certificados de comparação de radicais. Simulação
discreta de visitantes em um parque original.

- [Contrato, regras e resultados](docs/jogos/decisao-npc.md)
- [Dados de testes da primeira etapa](docs/jogos/dados/npc-estudo-1.json)
- [Seletor matemático automático e workers determinísticos](docs/jogos/npc-selector.md)
- [Despachante serial/paralelo, cache matemático e ensaios de NPCs](docs/jogos/npc-dispatch.md)

Execute `node examples/npc-park.mjs 128 10 3` para simular 128 visitantes
em três ondas. Execute `node experiments/npc-selector-report.mjs` para
reproduzir a campanha atual de desempenho e paridade dos workers (Node 24 + Python 3).

## Simulação visual interativa — Parque Geo

Mapa Canvas 2D original com até 128 NPCs, decisões nos cruzamentos,
filas FIFO, vagas de atendimento, orçamento e reação a mudanças nas vias
e instalações. Sem bibliotecas externas e sem IA para decidir rotas.

O modo Dinâmica atualiza fome, sede e diversão ao longo da visita.
O modo Única reproduz o primeiro experimento com uma compra por pessoa.

- [Necessidades dinâmicas e cinco experimentos](docs/jogos/necessidades.md)
- [HTML autônomo](examples/park-live/standalone.html) — baixar e abrir no navegador.
- [Arquitetura, instruções e resultados](docs/jogos/parque-2d.md).
- [Dados reproduzíveis](docs/jogos/dados/parque-2d.json).

O relatório é reproduzido com `node examples/park-live/report.mjs`.

## Licenciamento

Código-fonte visível para estudo e avaliação pessoal não comercial. O uso comercial depende de autorização escrita. Consulte [LICENSE.md](LICENSE.md) para os termos completos.

Contato: softloady@gmail.com.

## Terrenos, texturas e iluminação volumétrica

[Operações e limites](docs/render-effects.md): erosão térmica, recorte de tiles,
mistura de texturas, Rayleigh, cone de vapor, iluminação por ambiente e raios
crepusculares. Execute `node experiments/render-effects-report.mjs` para
reproduzir os cálculos sintéticos. Não é um renderizador GPU.

## Hidrologia, terreno procedural e dispersão Mie

[Erosão hidráulica, sedimentos, chunks globais e série de Mie](docs/terrain-hydrology.md),
com balanço de materiais por BigInt e lotes determinísticos em Node.
Execute `node experiments/terrain-hydrology-report.mjs` para reproduzir
os ensaios; o núcleo óptico é aproximado e não é um renderizador.


## CPU, GPU e concorrência de software

[Modelos de desempenho e escalonamento](docs/performance.md) calculam
ciclos equivalentes, orçamento por frame, throughput GPU, gargalos de banda,
speedup/eficiência e simulação de tarefas com dependências e recursos
exclusivos. Execute `node examples/performance-report.mjs`.
A sonda C++17 opcional mede tempo de execução e tenta ler contadores
de hardware Linux, distinguindo medições de hipóteses.

### Calibração automática com hardware real

[Coleta C++17 e perfis empíricos](docs/hardware-calibration.md): execute
`node examples/hardware-calibration.mjs` para medir cargas de computação,
cópia e mutex, tentar PMU Linux e TSC x86, detectar GPU OpenCL opcional,
ajustar taxas e validar previsões em amostras separadas.

### Laboratório de concorrência C++17 × C++20

[Experimentos comparativos e medições](docs/concurrency-lab.md):
`node examples/concurrency-lab.mjs` compila o mesmo código em C++17
e C++20, compara thread/jthread, latch, barrier, semáforos e atomic wait
com controles equivalentes e valida os checksums e tempos pelo núcleo.

## Economia de jogos

[Livro-caixa, estoque, ponto de equilíbrio e simulação de preços](docs/economy.md):
`node examples/economy-report.mjs` testa 10.000 combinações de preços
em três níveis de demanda (30.000 simulações); use `--all` para gerar
todos os resumos JSON. Moeda inteira, FIFO, lucro separado de caixa,
capacidade, reposição, estresse e busca exata na grade, sem GPU.
A exportação completa pode ser conferida por implementação independente
em Python: `python3 examples/verify-economy-report.py economy-cases.json`.

## GPU computacional virtual (somente CPU)

[Dispositivo de computação programável original](docs/virtual-gpu.md): lanes
lógicos em grupos, registradores Float32, buffers isolados, instruções matemáticas,
despacho serial/paralelo em workers de CPU e referência racional por amostragem.
Execute `node examples/virtual-gpu-report.mjs 500000 3` e
`node --test test/virtual-gpu.test.mjs` para reproduzir os ensaios.
Não emula uma GPU física, não cria novos recursos de hardware e não é um renderizador.

### GPU virtual — workers persistentes e C++ SIMD

[Etapa 2](docs/virtual-gpu-v2.md): cria dispositivo de CPU com pool de workers
reutilizável, escalonamento automático por carga e backend opcional C++17
escalar/SSE2 (quatro lanes Float32 físicas), sem AVX/GPU. O contrato v1
continua disponível. Execute `node examples/virtual-gpu-v2-report.mjs 500000 3`
para reproduzir a comparação completa, incluindo o custo de transporte.

### GPU virtual — memória local e barreiras

[Etapa 3](docs/virtual-gpu-v3.md): kernel declarativo v2, bancos locais
Float32 por grupo, barreiras uniformes, leituras de vizinhos e broadcast.
Prefixo inclusivo e soma por grupo, referência racional amostral e execução
serial/paralela em CPU. Preserva kernel v1 e backend C++ v1.
Reproduza com `node examples/virtual-gpu-v3-report.mjs 500003 3 64`.
