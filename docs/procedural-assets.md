# Geo Notebook — geometria procedural de assets (TypeScript / C++)

Rodrigo Lopes — Softdown. 28/12/2026 (Brasília).
Base Git: 0417163b2620a946a1d283ac7e5d412de2fd61f1.

## Decisões anteriores à implementação

Começar por uma família de malhas fechadas: contorno poligonal simples
(convexo ou côncavo), camadas em Z estritamente crescente, escalas
positivas uniformes e deslocamentos XY. Uma camada é obtida por
homotetia/translação do mesmo contorno; as arestas de camadas
consecutivas formam quads planos, triangulados com diagonal fixa.
Triangular os dois caps por remoção determinística de orelhas,
validando contorno, orientação e degenerescência previamente.
Permitir gerar perfis radiais poligonais por parametrização racional
do círculo, projetada em uma grade inteira com arredondamento explícito.
Isso evita dependência de seno/cosseno específicos de cada plataforma.

Aritmética inteira em limites que garantem exatidão de Number no TS
e de int64_t no C++17. Saída JSON no contrato vertices/faces do
Geo Notebook, e OBJ triangulado com coordenadas decimais exatas
em uma grade de potência de dez. Receita textual inteira comum,
API tipada em cada linguagem, sem bibliotecas externas. A implementação
TS não depende de Node; Node 24 executa via remoção de tipos.
A CLI C++ e a fila de workers Node ficam em módulos separados.
Comparar as duas implementações literalmente e verificar as malhas
com meshVolume/renderCheck. Não alterar os contratos existentes.
Primeiro incremento de loft fechado; não inclui booleanas, remesh,
UV, rig, materiais, formas com furos nem suavização de normais.
Conceitos clássicos: determinante 2D, orientação de polígonos,
triangulação por orelhas, homotetia e parametrização racional do círculo.

## Receita e APIs

Tipo LoftRecipe em src/procedural/loft.ts:

```ts
type LoftRecipe = {
  version: 1;
  unitsPerWorld: number;
  profile: [number, number][];
  layers: { z: number; scale: number; x: number; y: number }[];
}
```

Perfil no plano XY, coordenadas inteiras de -10000 a 10000.
De 3 a 128 vértices distintos; contorno simples sem vértices
consecutivos colineares nem autoencontros. O contorno horário é
normalizado preservando o primeiro ponto e invertendo os demais.
De 2 a 256 camadas, com z estritamente crescente, scale inteiro
1–10000, x/y/z inteiros de -100000000 a 100000000.
Perfil × camadas ≤ 16384 vértices. unitsPerWorld é uma potência
de dez de 1 a 1000000. Para vértice (u,v) e camada (z,s,x,y),
a posição é ((x+s·u)/unitsPerWorld, (y+s·v)/unitsPerWorld,
z/unitsPerWorld). As coordenadas de saída em JSON são frações
reduzidas em strings, os índices são números inteiros base zero.
As escalas devem ser positivas, portanto uma ponta totalmente
colapsada a um único vértice não é admitida nesta versão.

Formato textual interoperável ASCII (espaços, tabs e quebras de linha
aceitos; sem comentários nem tokens extras):

    GNLOFT1 100 4 2
    -1 -1
    1 -1
    1 1
    -1 1
    0 100 0 0
    100 100 0 0

Cabeçalho: versão, unitsPerWorld, contagem de pontos, contagem de
camadas. Depois n pares u v, seguidos de m quartetos z scale x y.
Esse exemplo gera um sólido de dimensões 2 × 2 × 1 e volume 4.

API TypeScript (pura, não importa APIs Node):

- readLoft(raw) — normaliza/valida estrutura, limites e níveis;
  a validação geométrica é feita na geração.
- parseLoftRecipe(text), encodeLoftRecipe(raw) — contrato textual.
- generateLoft(raw) — mesh {vertices,faces}, diretamente
  compatível com verify({version:1,op:'meshVolume',args:[mesh]})
  e renderCheck. RangeError com diagnóstico em entrada inválida.
- loftOBJ(raw) — OBJ triangulado, índices base um e coordenadas
  decimais exatas; sem UV, materiais ou normais explícitas.
- radialProfile(radius,quarterSegments) — perfil de 4 a 128
  pontos aproximando círculo, com raio inteiro 1–10000 e
  1–32 segmentos por quadrante. Espaçamento angular não uniforme.
  A projeção na grade pode produzir duplicatas ou colinearidade
  para raio baixo/resolução alta; esses perfis são rejeitados.
- loftVolume(raw) — volume analítico em fração reduzida (BigInt).

No C++17, inclua native/procedural/loft.hpp e compile loft.cpp.
O namespace geo_notebook fornece LoftRecipe, Layer, GridMesh,
parse_loft, encode_loft, generate_loft, radial_profile, mesh_json
e mesh_obj. A representação interna é a grade inteira; JSON e OBJ
têm o mesmo conteúdo geométrico do TS. A CLI aceita receita em stdin,
JSON por padrão, --obj e --recipe para serializações alternativas,
ou --radial RAIO SEGMENTOS para gerar o perfil. Código de saída 2
e diagnóstico em stderr para entradas inválidas. O cálculo
analítico independente de volume é fornecido na API TS; não foi
portado para C++ nesta etapa (seus produtos podem exceder int64_t).

Na raiz, exemplo de compilação nativa e exportação:

    g++ -std=c++17 -O2 -Wall -Wextra -Wpedantic -Werror native/procedural/loft.cpp native/procedural/main.cpp -o geo-loft
    ./geo-loft --obj < examples/procedural/horn.gnloft > horn.obj

Node 24 pode executar TS por remoção de tipos sem instalar dependências.
Para checagem estática em ambiente com TypeScript instalado:
`tsc -p src/procedural/tsconfig.json`. O compilador tsc não estava
disponível neste ambiente; os testes executaram o código TS em Node
24.24.0, não uma checagem estática nem um teste em navegador.
A API é independente do runtime, mas a fila é exclusiva de Node.

## Geometria e verificação

O determinante 2D decide orientação e interseção de segmentos
fechados. Verifica-se inicialmente que arestas não adjacentes
não se cruzam nem se tocam. Após normalizar para anti-horário,
retira-se em ordem de índice a primeira orelha convexa que
não contém nenhum outro vértice restante em seu triângulo
fechado. O cap inferior tem orientação invertida, o superior
tem orientação anti-horária; laterais ligam índices correspondentes
em dois triângulos por aresta. Em cada intervalo de z, a seção
interpolada mantém o contorno original por escala positiva e
translação; os quads são planos porque as arestas correspondentes
são paralelas. O domínio deliberadamente evita lofts arbitrários
que poderiam dobrar, girar ou cruzar o contorno. Não é um
algoritmo geral de reconstrução de superfícies.

Em ambos os backends, os determinantes do perfil usam inteiros
com módulo ≤ 800000000, a soma da área dupla ≤ 25600000000
e as coordenadas da grade têm módulo ≤ 200000000. Os produtos
e somas do gerador ficam abaixo de 2^53 (Number exato em TS e
int64_t em C++). O número de triângulos é 2V−4, incluindo caps,
onde V=n·m. Para o perfil radial, t=k/m, um quadrante amostra
(u,v)=((1−t²)/(1+t²),2t/(1+t²)). Multiplica-se pelo raio e
arredonda-se ao inteiro mais próximo no quadrante positivo,
com metade para cima; os demais quadrantes são rotações de
90° por troca de sinal/coordenada. As coordenadas arredondadas
não são uma circunferência exata; a triangulação trabalha na
grade resultante.

A fórmula independente de volume integra a área da seção
A·s(z)². Com área dupla inteira A2, a contribuição do intervalo
de altura dz é A2·dz·(s0²+s0·s1+s1²)/(6·unitsPerWorld³).
A verificação compara essa fração à soma dos tetraedros
orientados do núcleo Geo Notebook e verifica Euler 2 e
orientação positiva. A triagem completa renderCheck foi
executada nos três assets de exemplo e casos pequenos.
Nos casos grandes mede-se topologia e volume; não se alega
varredura de autointerseção de todos os assets da campanha.

## Assets prontos para ensaio de render

A pasta examples/procedural/ contém receitas e OBJ reproduzíveis:
column (coluna arquitetônica, 44 triângulos), horn (chifre
orgânico encurvado e afunilado, 764 triângulos), concave (peça
côncava, 32 triângulos). Os três retornaram contacts=clear no
renderCheck. Não possuem materiais, UV ou rig; destinam-se a
geometria de base, não a um asset final texturizado. Não foi
realizado render em engine externa.

## Workers e reprodução

`proceduralBatch(recipes,{workers:4})` em src/procedural/batch.mjs
usa workers Node com limite de 128 MiB de old generation por
worker (não limite rígido de memória total), 1–8 workers,
1–256 receitas e 131072 vértices agregados. Os erros individuais
retornam status invalid; resultados gerados têm status generated
e mesh. Ordem preservada e geometria independente entre itens.
O coordenador IA pode produzir receitas e passar o JSON ao
verificador e fila 3D existentes; esta etapa não adiciona
checkpoint da geração nem envia renders automaticamente.

    node --test
    node examples/procedural/report.mjs

Para regenerar os três exemplos versionados, use o mesmo
relatório com --write-fixtures (sem a opção compara os OBJ e
receitas gravados). C++ é compilado em diretório temporário
pelo teste e relatório. O teste de paridade é explicitamente
ignorado se g++ (ou CXX) não estiver disponível; nesta execução
estava disponível e passou.

[Relatório JSON](procedural-assets-report.json):
96 receitas, 41896 vértices, 83408 triângulos; 16 verificações
adicionais de volume na campanha e paridade nativa nas 96.
TS e C++ produziram malhas JSON idênticas. Testes automatizados
também comparam OBJ byte a byte e perfis radiais; o relatório
verifica as receitas e OBJ das três geometrias de exemplo.
Tempo local da campanha TS: 0,079 s serial e 0,193 s com quatro
workers. O custo de iniciar workers superou o ganho nesse lote
curto; 0,365 s no C++ inclui iniciar 96 processos CLI e comparar
JSON com TS, não representa desempenho isolado do gerador nativo.
Nenhum motor externo, pacote ou serviço pago foi utilizado.

Próxima expansão: perfis variáveis e rotação validada entre
camadas, pontas fechadas, lofts por curvas espaciais, operações
booleanas, UVs e normais suaves, geração adaptativa de LOD,
módulos de vegetação e criaturas articuladas, API de integração
nativa e workers para campanhas longas. Preservar as versões
de receita e o teste de paridade.

Suíte final: 207/207 aprovados, 11 novos, nenhum ignorado.
Arquivos novos: núcleo src/procedural/loft.ts e tsconfig.json,
orquestração batch.mjs/loft-worker.mjs, API e CLI native/procedural/,
test/procedural-loft.test.mjs, receitas e exemplos em
examples/procedural/, documentação e relatório JSON. A licença,
os contratos e os HTMLs do núcleo anterior não foram modificados.
