# Movimento contínuo e controle da fila 3D

Base ca979c7f0f187d59618eea4d3a7e1137c3092cda. Rodrigo Lopes, Softdown.
Incremento de 27/12/2026.

## Decisões antes da implementação

Manter ESM e racionais BigInt. O contrato opcional motion define
interpolação afim linear das posições mundiais entre quadros. Para
translações usar intervalos de tempo pelos eixos separadores. Para
movimento afim geral usar subdivisão com limites conservadores;
incertezas nunca liberam o render. Validar juntas rígidas nos quadros
com um contrato opcional skeleton. O coordenador continua determinando
a classificação a partir dos workers; o agente só ordena tarefas.
Orçamento de memória local estima a concorrência e limita heap dos
workers, sem pretensão de garantia estrita de RSS.

> A [etapa de arcos e skinning](skinning-3d.md) adiciona um contrato de rig separado. A análise contínua worldLinear permanece válida para o modelo afim descrito aqui.

## Formato de trabalho e limites das articulações

A entrada continua sendo o objeto job da [fila 3D](queue-3d.md).
Sem motion, a fila conserva o comportamento anterior. Inclua
`motion: "worldLinear"` para analisar os intervalos entre poses.
A trajetória adotada interpola os vértices mundiais de cada peça
de forma linear, depois da composição das matrizes da hierarquia.
Isso corresponde a uma interpolação afim por peça e não representa
a rotação circular de uma junta, SLERP, skinning ou curva de Bézier.

Para verificar um esqueleto nos quadros, acrescente skeleton.joints,
na mesma ordem de parts. Os pais precedem os filhos, há uma única
raiz e as matrizes locais devem ser rígidas, com linhas ortonormais
e determinante +1, verificadas com racionais.

| Tipo | Campos | Restrição |
|---|---|---|
| root | type | movimento rígido livre |
| fixed | type, anchor | translação fixa e rotação identidade |
| slider | type, anchor, axis, min, max | deslocamento no eixo local do pai, limitado |
| hinge | type, anchor, axis, min, max | dobradiça no eixo local do pai, ângulo de −90 a +90 graus |

anchor é um vetor de três strings racionais relativo ao pai, axis
é x, y ou z. Para hinge, min e max delimitam o seno do ângulo no arco
monótono especificado. Para slider, delimitam o deslocamento na unidade
do modelo. A âncora é fixa nos demais eixos. Não se impõe limite ao
deslocamento da raiz. O campo skeleton: "keyframes_validated" na saída
confirma a inspeção dos quadros, não a rigidez do movimento interpolado.

## Método de colisão contínua

A cada intervalo obtêm-se as duas transformações mundiais da peça.
Para a interpolação entre as partes lineares A e B, o determinante é
um polinômio de grau até três. Os quatro coeficientes de Bernstein
são os produtos mistos de três linhas, agrupados por quantas vêm de B.
Se todos forem positivos, há invertibilidade e orientação positiva
ao longo do intervalo. Se a condição suficiente falhar, a peça vai
para revisão. A fila exige também os testes discretos que cobrem
autointerseções e contenção nos quadros extremos. Uma transformação
afim invertível conserva as incidências dentro de uma peça.

A busca entre peças usa a caixa que contém os triângulos nos dois
extremos e uma árvore de caixas para cada peça alvo. A interpolação
linear garante que todos os pontos permanecem nessas caixas ao longo
do intervalo. Para triângulos em translação pura, o produto escalar
sobre eixos fixos separadores (normais, produtos vetoriais das arestas,
eixos no plano) produz desigualdades lineares em t. A interseção dos
intervalos fornece uma testemunha temporal racional. O núcleo verifica
o contato da testemunha. Caso a testemunha não seja confirmada, exige
revisão.

Para outras transformações afins, divide-se o intervalo ao meio até
profundidade cinco. Eixos calculados no meio e projeções das seis
posições de vértices nos extremos de cada subintervalo permitem
certificar separação. Uma interseção confirmada no meio fornece
testemunha exata. Sobreposição não resolvida é revisão. Nenhum
subintervalo incerto é aprovado. Um bloco limita a 10000 pares
detalhados ou 500000 visitas a caixas. A busca conserva contatos
já encontrados quando atinge um limite.

Os intervalos são retornados em intervals no relatório
com from, to, decision, faces, partes e time em contacts. time é a
fração do intervalo de quadros, entre zero e um. É a testemunha do
par registrado, não necessariamente o primeiro contato global.
A decisão geral considera todos os quadros e intervalos. Até que os
blocos obrigatórios terminem, não se libera o render. Os casos em que
o modelo real usa rotação por arco ou deformação por pesos de ossos
precisam de outro contrato e algoritmo de movimento.

## Controle de memória

O coordenador usa worker_threads e consulta o RSS global do processo
e process.availableMemory() a cada lote. O limite memoryBudgetMB padrão
é 2048 MiB, configurável de 128 a 65536. A reserva inicial é 64 MiB.
A estimativa por worker é 96 MiB mais 0,006 MiB por face estática
ou 0,010 MiB por face com movimento. O número de novos workers é
limitado pelo menor espaço disponível entre orçamento e sistema.
A estimativa também define o limite de heap da geração antiga do
V8; geração jovem limitada a 64 MiB. RSS pode crescer além do previsto
durante um bloco. Ao detectar pressão alta, o coordenador encerra a
equipe e recalcula a admissão. Se não couber um worker ou ocorrer
ERR_WORKER_OUT_OF_MEMORY, retorna complete=false, review
ou reject se já houver colisão, com paused e checkpoint anterior.
O lote incompleto não é gravado. Um novo orçamento pode retomar.

A opção onMemory recebe amostras do RSS, memória disponível, admissão
estimada e heap de workers ao terminar lotes. Não mistura essas amostras
com o relatório geométrico determinístico. O limite é um controle
operacional por estimativa, não um teto garantido de memória residente.
Cada worker ainda materializa a pose, suas caixas e, no movimento,
dois conjuntos de vértices. Não há armazenamento da geometria em disco
sob demanda. Use um worker e margem para outros serviços em uma VPS.
O perceptron local existente pode ordenar os blocos do intervalo,
sem alterar a classificação nem a política de admissão.

## Execução

```sh
node --test
node examples/motion-report.mjs
node examples/queue-check.mjs criatura.job.json criatura.checkpoint.json 2 Infinity 1536
```

A última opção da CLI é o orçamento em MiB. Em trabalhos anteriores
sem campos novos, mantém-se a chave de checkpoint v1. Os novos
contratos de movimento/esqueleto usam chave v2, incluindo a entrada
e blockSize, e conservam os resultados por ID, independentemente do
número de workers e do orçamento de memória. As verificações são
offline, com Node 24, sem pacotes ou serviços adicionais.

## Validação experimental

Os modelos são sintéticos, gerados pelo projeto e arredondados para
coordenadas inteiras. O teste de estresse usa um toro de 250 anéis
por 200 segmentos, com 50000 vértices e 100000 faces. O caso integrado
adiciona uma peça orgânica de 128 faces, raiz e junta deslizante.
As duas poses são válidas e não têm contato, mas a peça atravessa o
toro entre as poses. Veja as medições no relatório motion-report.json.


| Cenário | Triângulos | Blocos | Resultado | Tempo | RSS amostrado máximo |
|---|---:|---:|---|---:|---:|
| Toro estático | 100000 | 98/98 | candidate | 12,690 s | 924 MiB |
| Toro e peça orgânica | 100128 | 150/150 | reject no intervalo | 21,058 s | 1054 MiB |

Medições desta execução no ambiente de trabalho com Node 24.24.0,
com dois workers solicitados e usados. Não são estimativas de FPS
nem medições na VPS do usuário. O relatório está em [motion-report.json](motion-report.json).
O caso estático examinou 653444 pares. No integrado, cada pose
examinou 654356 pares e o intervalo, 91 pares candidatos antes das
interrupções por contato em cada bloco. Identificou faces 17398 e
115 com testemunha 728031/1045000 (aproximadamente 69,67% do intervalo).
A trajetória testada é de translação. Uma cena menor foi interrompida
no bloco 3 e retomada, com relatório idêntico ao obtido com um worker.
O teste automatizado adicional pausa por orçamento de 128 MiB depois
de gravar um bloco e retoma com orçamento padrão.

120 testes aprovados. Os testes cobrem translação, tangência, ausência de
interseção, interpolação afim não translacional, singularidade, juntas
fixas, deslizantes e dobradiças, raiz inválida, eixos/âncoras e limites,
checkpoints e redução da admissão por memória. O relatório articulado
anterior foi reproduzido. Durante o ensaio inicial, a medição da duração
estática também incluía a etapa integrada. O cronômetro foi corrigido e
os dois ensaios repetidos antes de gravar os tempos acima.

Arquivos: src/queue/{motion,skeleton,memory,coordinator,worker,pose}.mjs,
examples/{motion-report,queue-check}.mjs, test/motion3d.test.mjs.
A interface Canvas e o verificador discreto de malha não foram alterados.
Próximo passo: interpolação de movimentos rígidos de junta por arco
com limites de deslocamento, validação de skinning e reavaliação dos
intervalos incertos; medir em malhas autorizadas de produção e na VPS.
