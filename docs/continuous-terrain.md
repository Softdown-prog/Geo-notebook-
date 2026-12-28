# Contatos contínuos de skinning e navegação por terreno
Rodrigo Lopes — Softdown. Incremento de 27/12/2026 (Brasília).
Base: 88ee566538f0896cd862279d53ecfd23e3fd2bf5.

## Decisões antes da implementação

Manter ECMAScript e BigInt, sem dependências ou serviços externos.
Acrescentar uma opção de triagem contínua de pares de faces à fila de
skinning, preservando o comportamento dos trabalhos anteriores.
Usar caixas varridas outward-rounded, uma hierarquia de caixas
e subdivisão temporal. Para pares não incidentes, buscar e certificar
eixos de separação; para vizinhos, provar que a única interseção é
a topológica esperada. Em tempos racionais, testar contatos exatos
e reportar testemunhas, nunca presumir que ausência de testemunha
é ausência de colisão. Limitar trabalho e marcar revisão se necessário.

Para mapas, introduzir malha aberta de terreno triangulado, índice
de chunks em XY, altura baricêntrica e rota de pontos sobre faces
adjacentes por arestas compartilhadas. A navegação usa limites
racionais de inclinação, centros e pontos médios de portais; o custo
é L1 em 3D, não distância euclidiana ótima. A montagem de chunks
terá função pura e orquestração de workers Node determinísticos.
Conceitos matemáticos clássicos: inclusão intervalar, separação
convexa, produto escalar/vetorial, coordenadas baricêntricas e
busca de caminhos de Dijkstra. Implementação própria.

## Contatos contínuos na fila de rig

Use rig.continuous: true e rig.continuousContacts: true. O segundo
campo exige o primeiro, e ambos são booleanos. A opção é independente
de smooth. Os antigos trabalhos sem a opção continuam com o
comportamento e os checkpoints anteriores. A nova variante tem
checkpoint geo-queue-rig-v3; a unidade é o bloco já usado para
face×intervalo, acrescido da análise de pares. O agente local
prioriza blocos com testemunhas ou pares inconclusivos.

As matrizes intervalares G_i B_i^-1 são as do incremento anterior.
Cada vértice recebe uma caixa com a soma ponderada de suas
transformações. A translação comum do ator é removida, pois não
altera incidências entre quaisquer das peças. Para cada face,
a caixa varrida é o fecho das três caixas dos vértices. Uma árvore
de caixas binarias, escolhida pela maior extensão e ordenação
determinística, evita comparar todos os pares. Cada par de faces
é de responsabilidade da menor chave (parte, face); a comparação
inclui vizinhos da própria malha e faces de outras peças.

No nó temporal, os limites de ponto fixo BigInt de escala 2^40
são inclusivos e arredondados para fora. O nó conserva matrizes
intervalares e permite avaliação racional exata do instante médio.
A diferença de dois vértices é calculada agrupando os termos
ponderados por osso (como para as arestas da etapa anterior).
Isso cancela termos iguais antes de propagar caixas. As condições
suficientes para certificar separação são:

- Caixas varridas disjuntas em ao menos um eixo.
- Faces sem vértices comuns: escolher uma direção fixa e certificar
  que as nove diferenças de vértices possuem projeções estritamente
  do mesmo sinal. Normal de face, produtos vetoriais entre arestas,
  normais de arestas coplanares e eixos cartesianos são candidatos,
  obtidos da geometria exata no ponto médio. A escolha não é um
  certificado por si: são os limites intervalares que estabelecem
  o sinal durante todo o subintervalo.
- Faces com uma aresta comum: não coplanaridade contínua (produto
  misto estritamente não nulo) ou normais com produto escalar
  estritamente positivo. Na situação não coplanar, as duas
  superfícies só podem encontrar-se na aresta; na situação coplanar,
  orientação consistente e normais alinhadas implicam lados
  opostos da aresta.
- Faces com exatamente um vértice comum: plano que passa pelo
  vértice móvel, com normal fixa e os dois vértices restantes
  de cada face em semiespaços estritamente opostos. Além de eixos
  e direções geométricas, buscam-se projeções da origem sobre
  vértices, retas e planos afins dos quatro raios com sinais
  ajustados; se um separador estrito existe, o casco convexo dos
  raios não contém a origem e seu ponto mais próximo fornece
  uma direção candidata. A direção sempre precisa passar pelos
  testes exatos de sinal e pelos testes intervalares.
- Faces integralmente presas ao mesmo osso: incidências constantes,
  condicionadas à triagem discreta candidata nos extremos.
  A transformação afim comum de determinante positivo também
  dispensa comparações se já certificada.

O teste exato de contato no instante médio reutiliza conflict do
núcleo de superfícies, respeitando os elementos topológicos comuns.
Faces de área zero não são submetidas a esse teste (o certificado
de área separado é responsável pelo colapso). Uma testemunha armazena
segmento, t, IDs das partes e faces e o tipo de contato, encerrando
o bloco com rejeição. Se um eixo não puder ser certificado, divide-se
o intervalo e visita-se cada metade até profundidade 4; deixa-se
review para qualquer folha sem prova. O orçamento por bloco é de
20000 visitas intervalares, 50000 pares candidatos e 200000
visitas da árvore. Uma parada por orçamento nunca é aceita.
As testemunhas racionais podem detectar colisões não amostradas
em quadros, mas contatos em instantes não visitados podem
permanecer inconclusivos.

Para declarar continuous_surface_separation é preciso: ambos os
quadros candidatos, todos os blocos completos, áreas certificadas,
pares varridos integralmente examinados/provados, nenhum par
inconclusivo e nenhuma testemunha. As faces não incidentes não se
tocam, e as incidentes preservam apenas o contato esperado.
Dessa forma, dentro do modelo de superfícies fechadas e da triagem
inicial, uma peça não pode passar de exterior para interior de
outra sem cruzar sua superfície; não se conclui isso de um teste
de área isolado. Normais suaves continuam sendo checadas nos
quadros, não ao longo do tempo. O método não calcula o primeiro
tempo de contato, não resolve forças ou resposta física e não
é uma garantia de certificar toda deformação sem colisões.

Campos adicionais em rig.intervals[].deformation.contacts:
pairs, certified, unresolved, visits, comparisons, partial,
witnesses, affineBlocks e witnessStoppedBlocks. Pairs conta os
pares que sobreviveram às caixas e foram visitados (não todos os
pares possíveis); certified inclui a condição rígida. Um bloco que
encerrou ao detectar uma testemunha não examinou necessariamente
todos os seus pares, ainda que partial (orçamento) seja false.
Uma caixa disjunta na árvore é certificado de exclusão e não
incrementa pairs. As estimativas de admissão de memória da fila
permanecem heurísticas; os caches contêm apenas o intervalo ativo.

## Terreno e mapa por chunks

O núcleo browser/Node recebe um objeto terreno:

```json
{
  "vertices":[["-1","-1","0"],["0","-1","0"],["-1","0","0"],["0","0","1"]],
  "faces":[[0,1,2],[1,3,2]],
  "origin":["0","0"],
  "chunkSize":["1","1"],
  "blocked":[]
}
```

O terreno é uma superfície aberta, diferente do contrato de sólidos
fechados. Até 100000 vértices e 100000 triângulos, IDs inteiros não
repetidos por face, sem faces duplicadas, até duas faces por aresta
indiciada, projeção XY não degenerada. Vértices de camadas distintas
podem coincidir em XY; o índice não funde IDs por coordenadas.
Não se verifica que toda a malha é uma altura univalorada nem que
ela é globalmente livre de autointerseções. Uma rota percorre
somente a topologia declarada; sobreposições não criam portais
automáticos. O campo blocked é a lista de faces interditadas.

Cada triângulo é inserido em todos os chunks cujo índice inteiro
fica entre floor((minXY-origin)/chunkSize) e
floor((maxXY-origin)/chunkSize), inclusivos. Essa caixa conservadora
pode criar entradas para chunks não intersectados pelo triângulo;
a consulta usa coordenadas baricêntricas exatas para eliminar
falsos positivos. O chunkSize aqui é em unidades de mundo, não em
quantidade de tiles. O floor suporta negativos e BigInt.
A referência é limitada a 4096 chunks por face e 1000000
referências totais, verificadas antes da materialização paralela.

A API pura readTerrain/indexTerrain/terrainAt/routeTerrain
pode reutilizar a malha e o índice para múltiplos agentes.
O wrapper Node buildTerrainIndex divide as faces em ranges,
admite 1–8 workers (em lotes, cada worker recebe apenas as posições
das faces do seu bloco e os dados da grade), e remapeia IDs locais.
A junção em ordem canônica independe da ordem de conclusão.
Cada worker tem limite V8 de 128 MiB; não é limite rígido de RSS.
Não há checkpoint de mapas nem streaming assíncrono ou despejo dos
chunks: o índice completo permanece em RAM. Não se promete ganho
de velocidade para mapas pequenos, porque há custo de comunicação.

### Navegação

Uma face é transitável quando não está bloqueada e sua normal
n=(nx,ny,nz) satisfaz nx²+ny² <= maxSlope² nz². O limite é a
razão subida/distância horizontal, sem ângulos em ponto flutuante.
Somente faces que partilham uma aresta por IDs são vizinhas.
A rota exige face inicial/final e ponto XY pertencente a ela;
o chamador escolhe a camada, se houver mais de uma. Em cada
travessia é usado o ponto médio da aresta comum. Cada segmento
entre origem, centro de face e portal permanece dentro do
triângulo selecionado por convexidade; a sequência segmentFaces
identifica a face que suporta cada segmento. A busca de Dijkstra
usa custo L1 em 3D (|dx|+|dy|+|dz|) exato e não negativo.
A fila mínima desempata por ID da face. A rota minimiza custo
no grafo de centros e portais escolhido, não no espaço geométrico
contínuo nem euclidiano. Para o caso de mesma face, usa segmento
direto. Posições em uma aresta ou em dois andares são retornadas
como hits independentes, ordenadas pela altura e ID.

O avanço por uma distância acumulada L1 interpola a polilinha
com frações, informa segmento, posição, distância percorrida,
restante e arrived. Não valida uma polilinha arbitrária contra
um terreno; para garantias de superfície use a saída de terrainRoute.
Não contempla raio do NPC, largura de passagem, obstáculos móveis,
animação, colisão NPC–NPC, aceleração, atualização automática de
rotas ou integração visual com a simulação de parque existente.

| Operação verify v1 | args | Resultado |
|---|---|---|
| terrainChunks | [terreno] | entradas por chunk, número de faces, chunks e referências |
| terrainAt | [terreno, [x,y]] | chunk, quantidade de faces consultadas, hits com face, posição e blocked |
| terrainRoute | [terreno, {face,xy}, {face,xy}, maxSlope] | status found/blocked_endpoint/unreachable; faces, points, segmentFaces, cost, visited quando found |
| terrainAdvance | [points, distância acumulada] | point, segment, traveled, remaining, arrived |

## Ensaios reproduzíveis

```sh
node examples/park-live/build.mjs
node --test
node examples/continuous-terrain-report.mjs
```

Foram usados somente modelos procedurais e um terreno sintético de
128×128 células. Um ensaio de busca local determinística em uma
caixa de 12 faces encontrou um caso de autointerseção entre os
quadros (semente 123456789, gerador inteiro LCG, tentativa 1194
com índice começando em zero); a configuração fixa foi preservada
como regressão foldedSkin. Um primeiro ensaio orgânico deixou
20 pares em revisão; a busca adicional de separadores por projeções
afins reduziu esse resultado a zero na mesma malha, sem relaxar
a condição estrita nem alterar a geometria.

Veja [continuous-terrain-report.json](continuous-terrain-report.json)
para resultados completos e tempos de execução. No mapa, oito
trajetórias dirigem-se de lados opostos através de uma abertura
numa faixa bloqueada. As posições são polilinhas matemáticas de
NPCs pontuais, não uma simulação visual em tempo real.

### Resultados medidos

Node 24.24.0 no ambiente de trabalho, sem renderização externa.
Fila de rig com blocos de 64 faces e até 2 workers.

| Caso | Triângulos | Quadros candidatos | Pares candidatos de caixa visitados | Pares certificados | Decisão |
|---|---:|---:|---:|---:|---|
| Pele orgânica, 2 ossos, arco pequeno | 384 | 2/2 | 2710 | 2710 | candidate |
| Caixa ponderada, 3 ossos | 12 | 2/2 | 29 | 26 | reject |
| Corpo e membro, 2 ossos | 624 | 2/2 | 16515 | 16491 | reject |
| Pele orgânica, arco maior | 96 | 2/2 | 1214 | 1213 | review |

A primeira criatura tem 384/384 faces com não degeneração
certificada e todos os pares provados. O ensaio levou 0,633 s,
RSS máximo amostrado 173 MiB; a duração é indicativa e inclui
a triagem estática, não o render. Na caixa, as faces 2 e 4
da própria pele se cruzam em t=1/2. No corpo/membro, faces
0 e 252 em peças distintas se cruzam no mesmo tempo racional.
No arco maior uma dupla permanece inconclusiva, então o
trabalho não é liberado. O teste de checkpoint da pele de
96 faces interrompe após 7 de 9 blocos (um de intervalo já
concluído) e retoma com resultado idêntico à ordem alternativa.

O terreno contém 16641 vértices, 32768 triângulos, 289 chunks,
41472 referências e 250 faces bloqueadas. O índice serial e
o índice produzido por quatro workers com blocos de 2048
faces são idênticos. Neste ambiente, a leitura+montagem serial
levou 0,534 s, e a leitura+montagem paralela 0,706 s (a
comunicação superou a economia; não houve ganho de velocidade).
As oito rotas tiveram 246–410 faces cada e 136 posições
intermediárias/de extremos (17 por rota) verificadas sobre
a face indicada, sem ocupar uma face bloqueada. A busca e
a conferência das oito rotas levaram 0,595 s. Não são medições
de FPS nem de hardware de produção.

Suíte completa: 150 testes aprovados, 11 novos. Sem dependências
externas, serviços pagos ou mudanças em outros repositórios.
Arquivos principais: src/queue/{skin-interval,skin-contact,rig-job,
worker,coordinator,terrain-index,terrain-worker}.mjs,
src/{terrain,verify}.mjs, examples/{terrain-fixtures,continuous-terrain-report}.mjs,
test/continuous-terrain.test.mjs, documentação e HTML autônomo.

Próximas etapas: integração dos caminhos com o motor de necessidades
dos NPCs, navegação com raio e largura de portais, busca hierárquica
em chunks, carregamento incremental de mapas e refinamento
adaptativo dos pares temporais inconclusivos.
