# Arcos racionais e skinning 3D

Base 9f1144cee2b6e58fcf2a8a9508292ef2c75c05fa. Rodrigo Lopes, Softdown.
Incremento de 27/12/2026.

> Atualização posterior: [ligação orientada, normais suaves e certificados intervalares](rig-maps-3d.md). Esta página preserva o registro do incremento anterior.

## Decisões antes da implementação

Manter ESM, racionais BigInt e o núcleo independente de IA. Parametrizar
rotações em arco por tan(ângulo/2), interpolado racionalmente. Usar linear
blend skinning (LBS), com pose de ligação de orientação identidade e
deslocamentos hierárquicos, sem normalização implícita de pesos.
Os workers gerarão os quadros por demanda, usando a fila existente.
Validar superfícies deformadas em cada quadro. O relatório separará
aprovação dos quadros discretos da aprovação de toda a trajetória.
Sem certificados de separação entre quadros de uma deformação geral,
o intervalo será encaminhado para revisão.

## Contrato de rig

Uma entrada da fila contém rig e parts. Não misture rig com os
campos poses, motion ou skeleton da fila anterior. O coordenador
gera poses de amostragem de forma determinística. Cada osso tem
name único, parent como índice anterior (exceto raiz), offset
racional no referencial do pai e, opcionalmente, axis x, y ou z com
min e max racionais. O repouso tem orientação identidade, com
deslocamentos acumulados. Há uma única raiz. Ossos sem axis são
fixos na orientação local. A translação do ator pertence a keys[].root.
Cada key define angles na ordem dos ossos. O nome angles representa
o parâmetro u = tan(ângulo/2), não o ângulo em graus ou radianos.

Exemplo reduzido de rig (a geometria e pesos ficam em parts)

```json
{
  "bones": [
    {"name":"base","offset":["0","0","0"]},
    {"name":"cauda","parent":0,"offset":["2000","0","0"],"axis":"z","min":"-1","max":"1"}
  ],
  "keys": [
    {"angles":["0","0"],"root":["0","0","0"]},
    {"angles":["0","1/2"],"root":["0","0","0"]}
  ],
  "steps":4
}
```

Há 1 a 64 ossos, 1 a 32 chaves e até 256 quadros, com 1 a 32
subdivisões por segmento. Os parâmetros são limitados a [-4,4].
O domínio é um arco que não atravessa a singularidade do parâmetro
em 180 graus. Não há velocidade angular constante nem SLERP.
Os limites da junta incluem u=0 e cada chave deve respeitá-los.
A interpolação linear de u preserva o intervalo desses limites.

Cada part contém mesh, com vertices e faces como antes, e weights
com uma linha por vértice. Exemplo de linha:

```json
[[0,"1/4"],[1,"3/4"]]
```

De uma a quatro influências, índices únicos, pesos positivos e
soma exata igual a um. Nenhum peso inválido é corrigido automaticamente.
A topologia da pose de ligação é verificada antes da fila, mesmo
quando o primeiro quadro já está deformado. Autointerseções da malha
são inspecionadas nos quadros solicitados (inclua a ligação se quiser
inspecioná-la como quadro). As peças são fechadas e conexas, com
os limites de readMesh anteriores. A hierarquia é a dos ossos;
parent nas peças não é permitido no novo contrato.

## Matemática e operações públicas

O ponto (cos,sin) do círculo unitário é calculado por

    c = (1-u²)/(1+u²)
    s = 2u/(1+u²)

Para dois parâmetros u0 e u1 e tempo t em [0,1], usa-se
u = u0 + t(u1-u0). A matriz de rotação de mão direita tem determinante
+1 e preserva comprimentos. As composições locais para os eixos
dos pais são feitas com racionais. Cada osso tem matriz mundial
G_i e matriz de ligação B_i. A posição de saída é

    p' = soma_i w_i G_i B_i^(-1) p

B_i tem somente translação neste incremento; a inversa subtrai a
posição mundial do osso em repouso. A transformação da raiz inclui
a translação interpolada do ator. A versão usa linear blend skinning,
que pode perder volume, comprimir ou cruzar superfícies. Isso é
medido pela validação, não ocultado por suavização posterior.

| Operação verify v1 | args |
|---|---|
| arcRotation4 | [eixo, u0, u1, t] |
| skinFrame | [rig, parte com mesh e weights, {segment,t}] |

arcRotation4 retorna uma matriz 4×4. skinFrame retorna vertices e faces
exatos; execução verificada confirma a aplicação das fórmulas,
não a validade geométrica do resultado. A verificação de superfície
é etapa separada. O skinning não aceita cornerNormals no vínculo.
A inspeção recalcula as normais geométricas das faces; normais suaves,
tangentes, UVs, materiais e skinning dual quaternion ainda não existem.
A precisão de saída deve caber no contrato de 128 algarismos por
componente de fração; excesso rejeita o quadro.

## Fila, cobertura e render

Use inspect(job,{workers,blockSize,checkpoint,memoryBudgetMB}) ou
examples/queue-check.mjs. Os pesos e vértices de ligação ficam em RAM
no worker. Cada worker gera e guarda somente a amostra atual,
reaproveitando os dados de ligação já lidos. A malha passa por
verificação de topologia e volume, normais geométricas, autointerseções,
contatos interpartes e contenção. Erro geométrico da amostra é registrado
em poses[].invalid com o ID de bloco e diagnóstico, sem aprovar a
amostra nem abandonar as demais. Erros do contrato de entrada
interrompem a fila. O agente local continua ordenando as tarefas
e o orçamento usa a estimativa maior de movimento. Checkpoint novo
geo-queue-rig-v1 vincula o rig, pesos, amostras e tamanho de bloco;
os contratos anteriores continuam reproduzíveis.

O relatório inclui frames (segmento e t), poses (triagem de cada
amostra), rig.sampleDecision e rig.intervals. Duas condições
suficientes permitem certificar todo um intervalo: toda a geometria
está ligada rigidamente ao mesmo osso, ou os parâmetros dos ossos
não mudam e toda a geometria translada junto. Em ambos os casos
os dois extremos precisam ser candidatos. Uma colisão ou erro
em amostra rejeita o intervalo adjacente. A deformação geral por
pesos e o movimento relativo entre ossos ainda não têm certificado
contínuo; permanecem review, mesmo com todas as amostras candidatas.
O campo decision geral inclui esse requisito. Isso evita interpretar
uma amostragem de arcos como prova de ausência de colisões.

Para exportar uma amostra candidata individualmente:

```sh
node examples/rig-report.mjs --job > criatura.job.json
node examples/queue-check.mjs criatura.job.json criatura.checkpoint.json 2 Infinity 1024
node examples/rig-export.mjs criatura.job.json 2 json > quadro.json
node examples/rig-export.mjs criatura.job.json 2 obj > quadro.obj
node examples/mesh-check.mjs quadro.obj
```

O exportador só materializa a geometria, não autoriza um render.
JSON preserva as frações. OBJ arredonda a nove casas decimais por
aritmética inteira e não exporta materiais ou normais suavizadas.
Verifique novamente a geometria quantizada. Para múltiplas peças,
o OBJ agrupa objetos; a CLI mesh-check anterior analisa um único
sólido conexo por arquivo. Para a fila de múltiplas partes prefira
a entrada JSON, mantendo cada superfície separada. Não houve
submissão a renderizador externo, nem mudanças em outros repositórios.

## Testes e reprodução

```sh
node examples/park-live/build.mjs
node --test
node examples/rig-report.mjs
```

O relatório gera três casos procedurais próprios, com vértices
inteiros produzidos por anéis axiais, e revalida o OBJ exportado
de uma amostra menor. Os testes automatizados cobrem identidade,
determinante, pivôs, mistura de até quatro influências, árvore
hierárquica, limites, pesos inválidos, colapso de skinning, exportação,
contatos no arco e retomada com ordem e workers diferentes.

Um primeiro ensaio de alta densidade foi rejeitado por vértices
coincidentes junto aos extremos arredondados. A geração passou a usar
escala de coordenadas dez vezes maior (incluindo pivôs e distribuição
de pesos), preservando a forma e as regras de validação. O modelo
resultante é sintético e não representa asset de produção.

### Resultados medidos

Node 24.24.0 no ambiente de trabalho. Dois workers solicitados,
orçamento de 1024 MiB, blocos de 512 faces nos ensaios principais.
Veja [rig-report.json](rig-report.json) para os resultados por quadro,
quantidades, tempo e amostras de memória.

| Criatura | Triângulos por quadro | Quadros candidatos | Resultado de toda a trajetória |
|---|---:|---:|---|
| Nadador flexível, 3 ossos | 9216 | 9/9 | review: entre quadros sem certificado |
| Corpo e membro em arco, 2 ossos | 624 | 4/5 | reject: contato na amostra 2 |
| Rotação rígida, 1 osso | 288 | 5/5 | candidate: arco rígido comum |

No nadador, 4610 vértices, 2304 com dois pesos, 162 blocos completos
e 633488 pares detalhados. Total de 82944 instâncias de triângulo
ao longo das nove amostras, 13,111 s e RSS máximo amostrado de
334 MiB (incluindo o processo coordenador). No caso de colisão,
as faces 0 do corpo e 285 do membro se tocam na amostra central,
com extremos válidos. Um teste adicional automatizado demonstra
a rejeição de vértices coincidentes num colapso de skinning.
O arco rígido comum tem quatro intervalos certificados. O checkpoint
do nadador menor foi pausado depois de sete dos 54 blocos. A retomada
com dois workers foi idêntica à execução contínua serial.
O OBJ de 768 faces exportado da amostra 2 passou pela triagem anterior.

129 testes passaram, 9 novos. O relatório orgânico da etapa anterior
foi reproduzido sem diferenças; o HTML autônomo do parque foi
reconstruído para incorporar os dois novos operadores do núcleo.
A medição de tempo não é uma taxa de renderização e não foi feita
na VPS. Nenhuma comparação com ferramentas externas ou publicação
de assets privados.

Arquivos principais: src/rig.mjs, src/verify.mjs,
src/queue/{rig-job,coordinator,worker,pose}.mjs,
examples/{skinned-creatures,rig-report,rig-export}.mjs,
test/skinning3d.test.mjs. Próximas etapas: caixas de deslocamento
certificadas para arcos com múltiplas influências, normal suave
por vértice, matrizes de ligação com orientação e inspeção de
assets autorizados da produção.
