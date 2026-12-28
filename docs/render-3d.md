# Triagem geométrica de render • etapa 2

Base c5ac1e6c0a98ac9e1280b235b651efe599611df6. Rodrigo Lopes, Softdown / Softload.
Usar módulos ESM independentes para transformações afins e contatos
entre faces. Manter meshVolume como medição e acrescentar renderCheck
à CLI para inspecionar a superfície. Reutilizar frações exatas, sem
tolerância espacial. Limitar o trabalho de busca e marcar revisão
quando a varredura for parcial.

## API v1

Use verify({version:1,op,args}). Matrizes afins são quatro linhas de
quatro racionais em strings, com última linha ["0","0","0","1"].
Vetores coluna, translação na última coluna, escala na diagonal.

| Operação | args | Resultado |
|---|---|---|
| rotation4 | [eixo,cos,sin] | rotação de mão direita em x, y ou z, com cos² + sin² = 1 |
| compose4 | [A,B] | A × B aplica B primeiro |
| transformPoint3 | [M,p] | ponto homogêneo com w=1 |
| transformVector3 | [M,v] | direção com w=0 |
| transformNormal3 | [M,n] | inversa transposta da parte linear aplicada à normal |
| transformMesh3 | [M,malha] | cópia transformada com ordem corrigida em reflexões |
| renderCheck | [malha] | triagem de volume, superfície e normais |

Exemplo com escala, reflexão e translação

```json
{"version":1,"op":"transformPoint3","args":[[["2","0","0","10"],["0","3","0","-1"],["0","0","-4","1/3"],["0","0","0","1"]],["1","2","3"]]}
```

Resultado ["12","5","-35/3"]. O determinante linear é −24. Ao transformar
a malha, trocam-se o segundo e o terceiro cantos de cada triângulo,
inclusive suas normais. Matrizes singulares são inválidas para normais e
malhas. A operação de transformação exige a topologia de meshVolume.
Passe a malha resultante a renderCheck para a decisão antes do render.
A normal mantém a direção exata sem normalização automática. Uma raiz
irracional pode ser necessária para obter comprimento um.

## Contrato de superfície e fila

Use vertices e faces como na [etapa 1](geometria-3d.md). O campo opcional
cornerNormals contém uma linha por face com três vetores racionais, um
por canto. A CLI lê referências OBJ a vn, inclusive relativas. Referências
parciais ou inexistentes são rejeitadas. Sem referências, a análise usa
normais geométricas derivadas do produto vetorial. Para normais fornecidas,
a direção deve ter produto escalar positivo com a normal geométrica.
Nulas, tangentes e opostas são rejeitadas. Comprimento diferente de um
gera revisão, inclusive por arredondamento decimal. nonUnit conta cantos.

A busca divide caixas alinhadas aos eixos pela maior extensão e pela
mediana. Para cada par de caixas de triângulos sobrepostas, o núcleo recorta
arestas pelo plano e pelos três semiespaços do triângulo oposto, com
frações exatas e intervalos fechados. Vértice compartilhado permite apenas
o contato nesse ponto, testando as arestas opostas. Vizinhos com aresta
comum podem se sobrepor se coplanares e com normais opostas após a
verificação de orientação local. O primeiro conflito interrompe a análise
e registra dois índices de face de base zero em steps.

A CLI usa renderCheck. A classificação conservadora anterior continua
disponível diretamente em meshVolume. Uma superfície côncava ou com furo
passante pode agora receber candidate se fechada, orientada positivamente,
sem conflito na busca completa e sem alerta de normal. Atingir 500 mil
visitas a caixas ou 50 mil pares antes de acabar produz partial e review.
O estado verified sozinho não autoriza envio. Consulte decision na CLI
ou result.screening na API. A CLI retorna 1 se houver review ou reject.
Não há integração externa, avaliação de UV, textura, câmera, iluminação
ou qualidade de animação. A checagem cobre uma superfície conexa por vez.

## Reprodução

```sh
node examples/park-live/build.mjs
node --test
node examples/surface-report.mjs
node examples/mesh-check.mjs examples/meshes/box.obj examples/meshes/crystal.obj examples/meshes/normals.obj
```

O último comando inclui propositalmente três cantos com direção válida
e comprimento não unitário. Resultado esperado de revisão e código 1.

Node 24.24.0, 106 testes aprovados. A primeira expectativa para a reflexão
foi corrigida após conferir a conectividade original [0,32,33] e a
transformada [0,33,32]. O teste confirma a multiplicação do volume por 24.
A varredura inicial em um eixo esgotou o limite na malha de 4096 faces.
A hierarquia de caixas completou essa malha com 27128 pares.

| Modelo procedural | Faces | Resultado |
|---|---:|---|
| Toro | 1024 | candidato |
| Toro perfurado por deslocamento de um vértice | 1024 | rejeitado, faces 0 e 15 |
| Toro invertido | 1024 | revisão |
| Toro denso | 4096 | candidato |
| Toro com busca parcial | 9216 | revisão |

[Relatório reproduzível](surface-check.jsonl). A construção de teste
arredonda coordenadas trigonométricas para inteiros. Os cálculos exatos
valem para esses triângulos discretos. Estes ensaios não demonstram
correção universal nem medem o desempenho em assets de produção.

Implementação em src/affine.mjs, src/surface.mjs e src/verify.mjs.
Exemplos em examples/torus.mjs, examples/surface-report.mjs,
examples/mesh-check.mjs e examples/meshes/normals.obj. Regressões em
test/render3d.test.mjs. HTML do parque regenerado com o núcleo atual.
Próximo passo sugerido é retomar buscas parciais por blocos e testar
malhas reais autorizadas com normais de exportação arredondadas.
