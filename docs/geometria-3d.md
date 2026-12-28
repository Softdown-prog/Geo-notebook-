# Geo Notebook 3D • primeira etapa

Base Git 4438c821f5803bac8d1ac0e9b5f5d06cda06381d em 27/12/2026.
Rodrigo Lopes (Softdown / Softload). Aplicam-se os termos de LICENSE.md.

> Registro da etapa 1. A CLI atual usa [renderCheck da etapa 2](render-3d.md), incluindo normais OBJ e contatos entre faces.

## Decisões de arquitetura

Reutilizar frações BigInt, ESM e o contrato v1. Separar álgebra vetorial,
validação da superfície triangular e leitura de arquivos no Node. Usar
o produto misto para determinantes e volumes. Calcular a soma orientada
antes de tomar o módulo para preservar cancelamentos em sólidos côncavos.
Limitar a primeira etapa a uma superfície fechada conexa por solicitação.
A triagem local para renders deve indicar revisão quando não for possível
confirmar as condições geométricas exigidas. Nenhuma submissão automática.

## Contrato e matemática

Em src/verify.mjs, use verify({version:1,op,args}). src/contract.mjs
agora admite dígitos depois da letra inicial para identificar a dimensão.
Coordenadas e escalares são strings de inteiros ou frações, até 128
algarismos por componente de fração. Os índices das faces são números
inteiros de base zero no JSON.

| Operação | args | Resultado |
|---|---|---|
| vectorAdd3, vectorSub3 | [a,b] | soma ou diferença vetorial |
| vectorScale3 | [a,k] | vetor vezes escalar |
| dot3, cross3 | [a,b] | produto escalar ou vetorial |
| determinant3 | [a,b,c] | determinante das três linhas |
| tetrahedronVolume | [A,B,C,D] | volumes orientado e absoluto, coplanaridade |
| meshVolume | [objeto com vertices e faces] | volumes, orientação, limites e triagem |

Exemplo de entrada JSON para o verificador

```json
{"version":1,"op":"meshVolume","args":[{"vertices":[["0","0","0"],["1","0","0"],["0","1","0"],["0","0","1"]],"faces":[[0,2,1],[0,1,3],[0,3,2],[1,2,3]]}]}
```

O resultado esperado inclui volume "1/6". As fórmulas clássicas
implementadas em src/geometry3d.mjs e src/mesh3d.mjs são o produto
misto a·(b×c), o volume orientado det(B−A,C−A,D−A)/6 e a soma de
tetraedros orientados com origem comum. A caixa envolvente segue os
eixos das coordenadas. Volume em unidades cúbicas do modelo, sem conversão.
Para um tetraedro coplanar o volume é zero. Uma superfície fechada
com soma orientada zero é rejeitada para esta aplicação.

## Triagem local de um lote

Na raiz, com Node 24, execute

```sh
node examples/mesh-check.mjs examples/meshes/box.obj examples/meshes/crystal.obj
node --test
```

A CLI aceita arquivos OBJ triangulados ou JSON com vertices e faces,
até 16 MB por arquivo. No OBJ aceita decimais simples, índices positivos
ou relativos negativos e referências v/vt/vn. Lê somente a posição.
Ignora materiais, grupos, normais e UVs. Não triangula polígonos,
não aceita notação científica e não une vértices coincidentes.
Emite uma linha JSON por arquivo, continua após falhas e retorna código
1 se algum item exigir revisão ou rejeição. Exemplo em [mesh-check.jsonl](mesh-check.jsonl).

- reject indica falha de leitura ou validação. Há verificações de índices,
  duplicatas, área nula, arestas abertas ou com mais de duas faces,
  orientação local, componentes desconexos e leque de faces por vértice.
- candidate exige soma positiva, característica de Euler V−E+F igual a 2
  e todos os vértices no semiespaço interno de cada face.
- review inclui orientação global negativa, concavidade possível ou
  teste de semiespaços omitido quando vértices × faces excede 100.000.
  O volume continua disponível como módulo da soma algébrica.

O status verified confirma a execução da regra. A triagem não detecta
todas as autointerseções, sobreposições ou problemas de renderização.
A interpretação como volume físico pressupõe superfície simples fechada
sem autointerseção. Limites de 50 mil vértices, 100 mil faces e 8192 bits
no denominador da soma acumulada. Para a fila, preserve a decisão por
arquivo e encaminhe review para inspeção. Não há conexão com o renderizador.

## Testes e retomada

Node 24.24.0, 100 testes aprovados, incluindo sete em test/geometry3d.test.mjs.
Os dois OBJ originais em examples/meshes deram 24 e 5. A reentrância
côncava deu 1/12 e revisão. Cinco subdivisões de um tetraedro de arestas
coordenadas 32 produziram 2050 vértices e 4096 faces com volume 16384/3.
A primeira execução rejeitou nomes com dígitos no contrato. A correção
foi testada com a suíte completa. O HTML autônomo do parque foi
regenerado com node examples/park-live/build.mjs para manter o núcleo
embutido atualizado. Nenhuma dependência externa foi incorporada.

Próxima etapa sugerida para malhas de produção é localizar pares de
triângulos com caixas sobrepostas e testar interseções, diferenciando
contatos válidos entre vizinhos. Validar depois com assets autorizados
da fila e definir as unidades da cena.
