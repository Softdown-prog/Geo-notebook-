# Ligação orientada, normais suaves, cobertura contínua e mapas

Rodrigo Lopes — Softdown. Incremento de 27/12/2026.
Base: 3cacf78c11e7ef5eb04c7a7ae53654391f1dec66.

> Atualização posterior: [contatos contínuos e navegação em terrenos](continuous-terrain.md). Este texto mantém o registro do incremento anterior.

## Decisões antes da implementação

Manter ECMAScript, BigInt, contrato verify v1 e a fila determinística.
Adicionar orientação rígida de repouso local opcional por osso e calcular
as matrizes mundiais de ligação e suas inversas, sem aceitar cisalhamento
ou escala na ligação. Recalcular normais suaves por soma de produtos
vetoriais das faces incidentes na pele já deformada; conservar sua direção
racional e separar a normalização aproximada de exportação.
Analisar intervalos de arcos com aritmética de intervalos de ponto fixo
BigInt com arredondamento para fora. Em cada triângulo, encerrar produtos
vetoriais de arestas ponderadas e subdividir tempos inconclusivos com
orçamento explícito. Não inferir ausência de contatos entre superfícies
somente a partir da não degeneração; certificar uma transformação afim
comum de determinante positivo quando todas as influências forem iguais.
Usar tarefas de intervalos na fila, com checkpoint versionado e
limites de profundidade/trabalho. Manter trabalhos antigos compatíveis.
Para mapas, usar referenciais cartesianos afins, projeção 2D com altitude
conhecida, divisão euclidiana em tiles/chunks e interpolação baricêntrica
de altura sobre triângulos. Sem dependências, georreferenciamento ou IA
para decidir a matemática. Fórmulas clássicas (matrizes ortogonais,
produto vetorial, determinante, divisão euclidiana, coordenadas
baricêntricas e inclusão intervalar), sem consultar código externo.

## Ligação e normais

Cada osso pode receber bindRotation, uma matriz 3×3 de strings racionais
no referencial do pai. Deve ser ortogonal (linhas ortonormais) e ter
determinante +1; reflexões, escala e cisalhamento são entradas inválidas.
O offset continua sendo a translação local no referencial do pai.
Sem bindRotation, a orientação de repouso é identidade, como antes.
Por exemplo, uma ligação com rotação Z cujo cos=3/5 e sin=4/5:

```json
[["3/5","-4/5","0"],["4/5","3/5","0"],["0","0","1"]]
```

B_i é a composição mundial das matrizes locais de ligação; a inversa
é (R^T, -R^T p). G_i(t) compõe offset e orientação local R_bind R_arc(t),
com a translação adicional do ator apenas na raiz. O arco ocorre no
eixo local do osso. A expressão da pele continua p'=sum w_i G_i B_i^-1 p,
com pesos racionais positivos que somam 1. Com u=0 e root=0,
G_i=B_i, logo a pose recupera a malha de ligação exatamente.

Normais suaves são opcionais nas partes (smooth: true). Para cada
vértice v, acumulam-se os produtos vetoriais (b-a)×(c-a) de todas as
faces incidentes orientadas. Isso pondera por duas vezes a área da face
e mantém o campo coerente com as posições deformadas, em vez de
simplesmente misturar normais de repouso. As direções exatas não são
unitárias. Um vetor zero, ou produto escalar não positivo entre uma
normal de vértice e uma de suas faces, pede review. Arestas duras,
grupos de suavização, tangentes e normal maps não são implementados.
Uma malha válida pode requerer revisão estética de normais (por exemplo,
a tetraédrica de referência, com direções tangentes a algumas faces).
O worker registra contagens por peça em poses[].smooth; não ignora
problemas de suavização. Para JSON, skinFrame retorna vertices, faces
e, se smooth foi solicitado, smoothNormals com directions, zeroVertices,
misalignedCorners e decision. O verificador de superfície anterior
recebe apenas vertices e faces ou seu contrato cornerNormals original.

O exportador OBJ escreve vn e faces v//vn quando smooth é habilitado.
Cada componente n_i / sqrt(n·n) é truncado em 9 casas usando raiz
inteira, erro absoluto menor que 10^-9 por componente. Isso não produz,
em geral, norma exatamente 1; o verificador OBJ anterior
continua sinalizando review para normais não unitárias. A direção
racional não é arredondada no JSON. Para exportar OBJ de uma malha
com normais em revisão, a CLI falha; não substitui automaticamente
as normais. O OBJ de peças mistas com e sem vn é válido como formato,
mas a CLI mesh-check atual não aceita referências parciais a normais;
use arquivos separados ou opções uniformes. A quantização dos vértices
e normais exige nova inspeção. Não há execução de renderizador.

## Certificado contínuo opcional

Ative rig.continuous: true para acrescentar blocos de intervalos aos
blocos de quadros discretos. Cada worker materializa uma amostra ou
uma hierarquia intervalar de um intervalo por vez. O agendador local
prioriza também testemunhas e blocos inconclusivos. A entrada continua
sujeita às mesmas restrições de ossos, pesos, poses e precisão.
Trabalhos com os novos recursos usam checkpoint geo-queue-rig-v2;
trabalhos legados sem esses campos preservam o formato v1.
O checkpoint grava blocos de intervalos e amostras, e o relatório
ordena resultados canonicamente. Limites existentes de memória
são estimativas de admissão e heap, não garantia rígida de RSS.

A aritmética intervalar representa cada extremidade como inteiro em
unidades de 2^-40; divisão para conversão, multiplicação e arredondamento
usam floor/ceil exatos com BigInt. Soma, subtração e multiplicação
de intervalos são inclusivas; multiplicação avalia os quatro produtos.
Para parâmetros u do arco, c=(1-u²)/(1+u²), s=2u/(1+u²).
Seus extremos no intervalo fechado ocorrem nos extremos do domínio
ou em u=0 para c e u=±1 para s (derivadas racionais). Avaliar esses
pontos e compor com matrizes de ligação e hierarquia fornece caixas
que contêm todas as matrizes G_i B_i^-1 durante o intervalo.

Para a aresta entre vértices a,b:

    e = sum_i M_i (w_bi b - w_ai a) + sum_i T_i (w_bi - w_ai)

onde M,T são as partes linear e de translação da transformação
G_i B_i^-1. A translação mundial do ator cancela, pois ambas as
somas de pesos são 1. Agrupar primeiro por osso reduz a largura
das caixas, especialmente quando os pesos são iguais. Se uma
componente da caixa do produto vetorial de duas arestas exclui zero,
a área desse triângulo é estritamente positiva ao longo de todo o
subintervalo. Um triângulo ligado integralmente ao mesmo osso
preserva a área por rigidez.

Se não houver certificado, avalia-se exatamente o ponto médio.
Produto vetorial zero é uma testemunha de colapso (face, segmento e
tempo racional), suficiente para rejeitar. Caso contrário, subdivide-se
até profundidade 5 (32 folhas), com limite de 32768 visitas por bloco.
Se uma caixa inconclusiva persistir, a face conta como unresolved,
não como válida. Uma testemunha encerra o bloco e as faces restantes
são contadas como não certificadas. O orçamento é determinístico por
bloco, não depende da ordem de conclusão ou velocidade da CPU.
Mudanças no tamanho do bloco podem mudar o orçamento disponível por face.
Colapsos em tempos não visitados podem ficar inconclusivos.

Quando todos os vértices **de todas as peças** têm exatamente a mesma
distribuição de pesos, a deformação é uma transformação afim comum.
Se a caixa do determinante da sua parte linear tem limite inferior
positivo em todos os subintervalos, ela é invertível e preserva orientação
e incidências. Com os dois quadros candidatos, todo o intervalo pode
ser candidato segundo a triagem geométrica existente. As duas condições
rígidas/translation do incremento anterior continuam válidas.
Para pesos variáveis, mesmo todos os triângulos com área certificada
não garantem injetividade global, orientação de volume ou ausência de
autointerseção/contato entre peças: o resultado fica em review, com
reason continuous_faces_nonzero_contacts_unresolved. O campo
deformation contém certified, unresolved, visits, blocks, pending,
affine (certificado afim completo), witnesses e invalid. Quadros
candidatos nunca bastam para liberar deformações gerais não certificadas.
As normais suaves são verificadas nos quadros, não continuamente.
Sem contagem de tolerância flutuante nem prova formal universal; as
garantias são regras suficientes dentro da representação e triagem do núcleo.

## Coordenadas geométricas de mapas

Quatro operações independentes do rig e da fila, em src/maps.mjs.
Os valores são frações ou inteiros, não longitude/latitude.
O mapa usa séries de coordenadas cartesianas de jogos em unidades
compatíveis; o sentido dos eixos é definido pelo usuário.

| Operação verify v1 | Argumentos em ordem | Resultado |
|---|---|---|
| boneBindings | rig | matrizes 4×4 bind e inverseBind de cada osso |
| smoothNormals3 | mesh fechado e conexo | direções e diagnósticos de normais |
| mapProject | base, [x,y,z] | [screenX,screenY] |
| mapUnproject | base, [screenX,screenY], altura z conhecida | [x,y,z] |
| mapCell | grid, [worldX,worldY] | tile, chunk, inChunk, fraction, tileOrigin |
| mapHeightAt | A, B, C em 3D, [x,y] | inside, weights, height (null se fora) |

A base é {origin, x, y, z?}, quatro pares racionais. A projeção
é origin + x*worldX + y*worldY + z*worldZ. O eixo z é opcional
(padrão zero). Os vetores x,y devem ser independentes; a volta
resolve o sistema linear 2×2 após descontar o efeito da elevação.
Exemplo isométrico em pixels:

```json
{"origin":["640","360"],"x":["32","16"],"y":["-32","16"],"z":["0","-24"]}
```

Não há câmera perspectiva, recorte ou recuperação de uma altura
desconhecida a partir de uma imagem 2D. Em 2D top-down, z pode ser
zero e x,y ortogonais; também funciona com inversão do eixo vertical.

Grid é {origin,tileSize,chunkSize}, cada qual um par. tileSize
deve ser positivo e chunkSize positivo inteiro (tiles por chunk).
Subtrair origin, dividir por tileSize e aplicar floor (inclusive
negativos). Cada tile pertence ao intervalo semiaberto [i,i+1).
Dividir o tile pelo tamanho do chunk com floor assegura que o índice
local fica em [0,chunkSize). fraction fica em [0,1); tileOrigin
permite reconstruir a coordenada mundial exatamente.
Índices de tiles/chunks são strings inteiras, inclusive para valores
maiores que Number.MAX_SAFE_INTEGER.

mapHeightAt resolve as coordenadas baricêntricas no plano XY
do triângulo de terreno e soma as alturas z ponderadas. Arestas
e vértices pertencem ao triângulo; fora dele retorna height=null.
Projeção XY colinear (incluindo parede vertical) é inválida.
Não seleciona sozinho um triângulo em uma malha de terreno, não
resolve sobreposições de andares nem carrega mapas reais.

## Reprodução

```sh
node examples/park-live/build.mjs
node --test
node examples/rig-maps-report.mjs
node examples/rig-maps-report.mjs --job > criatura.job.json
node examples/queue-check.mjs criatura.job.json criatura.checkpoint.json 2 Infinity 1024
node examples/rig-export.mjs criatura.job.json 2 obj > quadro.obj
```

Modelos são sintéticos e gerados localmente, sem assets privados.
A criatura de seis ossos usa uma cadeia com quatro influências
possíveis e duas ramificações que movem peças orgânicas separadas.
Os pesos variam continuamente na coordenada longitudinal da pele.
O protótipo não remenda automaticamente a junção entre as peças.
Um teste inicialmente esperava normais suaves candidatas no tetraedro
e falhou: os produtos escalares de algumas quinas são zero. Corrigiu-se
a expectativa para review, preservando a regra conservadora.

### Resultados medidos

Node 24.24.0, ambiente de trabalho local, 2 workers solicitados,
orçamento de 1024 MiB, blocos de 256 faces nos ensaios principais.
O [relatório JSON](rig-maps-report.json) registra as decisões por
quadro, intervalo e peça. Não são métricas de FPS ou da VPS.

| Caso | Triângulos/quadro | Quadros candidatos | Faces × intervalos certificadas | Decisão |
|---|---:|---:|---:|---|
| Pele flexível ramificada, 6 ossos | 2784 | 7/7 | 16704/16704 | review (contatos contínuos não certificados) |
| Mistura afim comum, 3 ossos | 288 | 2/2 | 288/288 | candidate |
| Mistura com colapso entre quadros | 288 | 2/2 | 0/288 | reject (t=1/2, testemunha exata) |

Na criatura ramificada, 3 peças e 1398 vértices, dos quais 244 com
um peso, 338 com dois, 672 com três e 144 com quatro. Todos os
vértices e cantos tiveram normais suaves válidas nos sete quadros.
143 blocos completos, 20,962 s, RSS máximo amostrado 267 MiB e
heap máximo amostrado de worker 55 MiB. O ensaio incluiu a suíte
de testes em execução concorrente no ambiente, portanto o tempo
é apenas indicativo. A mistura afim comum teve determinante
positivo certificado em todo o segmento. A mistura colapsada
tinha as duas amostras candidatas, mas os dois blocos intervalares
encontraram área zero no meio; foi rejeitada sem acrescentar
uma amostra discreta ao calendário. Outro teste usa colapso em
tempo não diádico: sem testemunha exata nem certificado, review.

Retomada: pausado após 45 de 78 blocos (42 blocos de amostras e
pelo menos um bloco de intervalo já concluído); retomada idêntica
à serial. O relatório de mapas fez 4225 idas e voltas racionais de projeção,
4225 decomposições em tiles/chunks reconstruídas exatamente e
561 posições dentro de um triângulo de terreno (9011 casos).
A suíte completa passou 139/139 testes, 10 novos. O teste OBJ
com vn verificou leitura e direção; o resultado foi review devido
à norma não exatamente 1 da quantização, conforme esperado.

Arquivos: src/{rig,smooth,maps,verify}.mjs,
src/queue/{skin-interval,rig-job,worker,coordinator}.mjs,
examples/{rig-export,rig-maps-creatures,rig-maps-report}.mjs,
test/rig-maps.test.mjs, HTML autônomo reconstruído e documentação.
Sem serviços pagos, dependências novas, render externo ou
modificação de outros repositórios. Próximos passos: separação
contínua de faces não incidentes, normais com grupos de suavização,
busca espacial em malhas de terreno e integração de mapas com
a navegação de NPCs e renderização 2D/3D.
