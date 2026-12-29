# Geo Notebook • incremento 1

Rodrigo Lopes (Softdown / Softload) · 27/12/2026 · [Licença](../LICENSE.md)

## Decisão antes da implementação

A fase solicitada reúne as três primeiras etapas do AGENTS.md e antecipa o
contrato. Primeiro testar frações, depois reutilizá-las em expressões e
construções, por fim validar pedidos de agentes. Sem interface nesta entrega.

TypeScript permitiria checar variantes de pedidos durante o desenvolvimento,
mas ainda exigiria validação de JSON em execução e emissão de JS para a web.
Escolhemos módulos ECMAScript com JSDoc e BigInt, sem dependências ou build.
O custo é ter menos garantias estáticas. Reavaliar TypeScript quando crescer
o número de variantes. Só os testes dependem do Node.

- src/rational.mjs mantém frações reduzidas com denominador positivo.
- src/algebra.mjs e src/geometry.mjs dependem da aritmética e não conhecem agentes.
- src/contract.mjs define o envelope e seus estados.
- src/verify.mjs seleciona regras e registra etapas para o futuro caderno.

Conhecimento clássico usado diretamente, sem consultar implementações externas.
Referências conceituais em Euclides, Elementos, VII.2 (MDC), I.47 (Pitágoras)
e XII.2 (proporção entre áreas de círculos e quadrados dos diâmetros).
Também usamos distributividade, determinante plano e produto escalar.

## Contrato JSON v1

Exemplo executável na raiz com Node 24 ou em módulo web servido a partir da raiz.
O transporte é livre. Passe JSON já decodificado.

```js
import {verify} from './src/verify.mjs'
const request = {version: 1, op: 'distance', args: [['0','0'], ['3','4']]}
console.log(verify(request))
```

```json
{
  "version": 1,
  "request": {"version":1,"op":"distance","args":[["0","0"],["3","4"]]},
  "status": "verified",
  "rule": "segment_length",
  "steps": [{"squaredLength":"25"}],
  "result": "5",
  "diagnostic": "ok"
}
```

Exatamente três campos de entrada. A versão é o número 1. O nome começa com
letra minúscula e aceita letras e dígitos ASCII até 48 caracteres no total. args é uma lista
posicional. Cada escalar é uma string inteira ou fração como "-2/3", até
128 dígitos por componente, sinal negativo opcional em ambos. Sem espaços,
decimais, denominador zero ou conversão de números JSON. O limite vale para
entrada. Resultados maiores podem excedê-lo. Pontos são pares [x,y].

| op | Argumentos em ordem | result |
| --- | --- | --- |
| add, sub, mul, div | a, b | racional reduzido, b diferente de zero na divisão |
| compare | a, b | número -1, 0 ou 1 conforme a seja menor, igual ou maior |
| simplify | expressão | lista canônica |
| equivalent | duas expressões | igualdade de formas canônicas |
| distance | A, B | comprimento do segmento, racional ou {"sqrt":"2"} para √2 |
| line | A, B distintos | [a,b,c] de ax+by+c=0, sem normalizar escala |
| triangleArea | A, B, C não colineares | metade do valor absoluto do determinante de AB e AC |
| angle | A, B, C | ângulo ABC em B, zero, acute, right, obtuse ou straight |
| angleMeasure | A, B, C, bits | {"radians":{"lower","upper"},"degrees":{"lower","upper"}}: intervalo racional certificado da medida, largura ≤ 2^-bits em cada unidade |
| circleArea | centro, raio positivo | {"piTimes":"9"} para 9π |
| circleCircumference | centro, raio positivo | {"piTimes":"3"} para 3π (coeficiente racional de π, como em circleArea) |
| polygonArea | lista de 3 a 4096 pontos | área exata: metade do módulo da soma de shoelace; a soma com sinal fica nas etapas |
| polygonPerimeter | lista de 3 a 4096 pontos | racional quando todos os lados são racionais; senão {"radicalSum":[{"base","coefficient"}],"rational":...,"interval":{"lower","upper","bits":64}}, a soma formal exata Σ coeficiente·√base mais a parte racional, com intervalo certificado |
| pythagoras | a, b, c positivos formando triângulo | booleano para a²+b²=c² na ordem dada |
| multiBaseMagnitude | mesmos argumentos de compareMultiBaseRadicalSums | sinal, intervalo de potência decimal e ordem única quando comprovada, [certificado v2](matematica/radicais-etapa6.md) |
| compareMultiBaseRadicalSums | objeto left,right,maxDegree,maxBits; cada termo mantissa,exponent,offset,count | sinal certificado por classes quadráticas e potências decimais esparsas; [contrato](matematica/radicais-etapa5.md) |
| compareSymbolicRadicalSums | objeto baseExponent,left,right,maxDegree | sinal certificado de radicais 10^E+offset com multiplicidades, magnitude opcional; [contrato](matematica/radicais-etapa4.md) |
| compareRadicalSums | lista de radicandos, outra lista, bits | -1, 0, 1, ou null se inconclusivo; [contrato e certificados](matematica/radicais.md) |
| decideNpc | world, npc, maxBits | ação, destino, caminho e custo certificados ou null se inconclusivo; [contrato](jogos/decisao-npc.md) |
| terrainErosion | objeto de alturas, talus, taxa e iterações | relaxamento térmico inteiro conservativo |
| mapClipTriangle | objeto triangle,bounds | recorte racional XY com Z interpolado |
| textureBlend | objeto de camadas RGBA e pesos | mistura racional em luz linear |
| rayleighScatter | objeto de comprimentos de onda, referência, cosseno e trajeto | coeficientes exatos relativos e fase simbólica |
| vaporCone | objeto de ápice, centro, raio, densidade e ponto | pertinência e densidade racional modelada |
| imageBasedLighting | objeto de mapa RGB, normal e albedo | quadratura difusa aproximada |
| crepuscularRay | objeto de segmentos, fundo e fase | integração aproximada de espalhamento único |
| sedimentTransport | grades de altura, água, sedimento e taxa | transporte inteiro conservativo por passo |
| hydraulicErosion | grades, rocha, chuva, evaporação e taxas | erosão/deposição discreta com balanço exato |
| terrainChunk | seed, coordenadas globais, tamanho, oitavas, mesh | alturas inteiras e malha opcional com costuras exatas |
| mieScatter | raio, índice real, ondas e cossenos, densidade e trajeto | série numérica de Mie para esferas não absorventes |
| economyLedger | caixa inicial, estoque FIFO e transações | caixa, lucro, estoque, identidade contábil |
| economyBreakEven | custo fixo, preço, custo unitário e capacidade | margem, volume de equilíbrio e viabilidade |
| economySimulate | cenário diário, fator de demanda e histórico | lucro, caixa, estoque, vendas e atendimento |
| economySweep | cenário, eixos, stress e restrições | combinações, grade robusta, ranking e restrições |
| compareConcurrency | amostras pareadas C++17, controle C++20 e primitiva C++20 por workload | medianas, speedup, vitórias e faixas observadas |
| calibratePerformance | amostras de treino/validação de hardware por workload e workers | perfil empírico racional, erros e candidatos validados |
| predictCalibrated | quantidade, taxa empírica e prazo em ns | tempo previsto e margem racional |
| cpuBudget | objeto de instruções, CPI, frequência, núcleos, paralelismo, banda e prazo | ciclos equivalentes e cenários racionais de tempo |
| gpuBudget | objeto de operações, lanes, frequência, utilização, bandas, transferência e prazo | throughput, gargalo e cenários racionais de tempo |
| parallelSpeedup | objeto de tempo serial, fração paralela, workers e overhead | speedup e eficiência por Amdahl |
| scheduleTasks | objeto de workers e tarefas com dependências e recursos exclusivos | escalonamento determinístico, cotas e ocupação |
| hypothesis | texto não vazio | null, enunciado apenas registrado no retorno |

Uma expressão é uma soma de até 64 pares [coeficiente,nome]. Nome vazio
indica constante. Variáveis começam com letra ASCII e aceitam letras, dígitos
e sublinhado, até 32 caracteres, diferenciando maiúsculas. Por distributividade,
somam-se coeficientes de mesmo nome, removem-se zeros e ordenam-se nomes por
código ASCII. Lista vazia vale zero. Exemplo para 2x − x + 3 = x + 3:

```json
{"version":1,"op":"equivalent","args":[[["2","x"],["-1","x"],["3",""]],[["1","x"],["3",""]]]}
```

A equivalência vale para variáveis racionais independentes. Sem interpretação
de texto livre, produtos de variáveis ou equações gerais. A geometria usa
o plano cartesiano com unidades compatíveis. O ângulo é classificado sem
medida aproximada; quando a medida é pedida, a op angleMeasure a devolve
como intervalo racional certificado — séries alternadas de Taylor com
arredondamento diádico externo, redução de meio-ângulo e π pela fórmula
de Machin —, nunca um float apresentado como exato, e o intervalo pode
ser refinado pedindo mais bits. O perímetro agrupa os lados pelas classes
de razão quadrada da forma normal de compareRadicalSums (menor radicando
da classe como base, sem fatoração em primos). A raiz é racional se numerador e denominador reduzidos
forem quadrados perfeitos, caso contrário o radicando permanece intacto.

- verified indica execução concluída com diagnóstico ok. Um resultado false
  refuta a relação na entrada dada. Nenhum teste numérico prova um teorema geral.
- hypothesis indica unproven. unsupported indica unknown_rule para operação
  desconhecida em envelope válido.
- inconclusive indica orçamento de precisão esgotado sem certificar o sinal
  na comparação de somas de raízes. Ver [comparação de radicais](matematica/radicais.md).
- invalid indica falha no formato ou domínio, por exemplo invalid_request,
  wrong_arity, invalid_rational, zero_denominator ou division_by_zero.
  A regra pode ser null antes da seleção e as etapas podem estar incompletas.
  Fora de verified, result é null.

O retorno inclui a entrada original. Antes de expor em rede, limitar tamanho
e profundidade do JSON no transporte. Não há servidor, armazenamento, interface,
modelo integrado ou demonstrador formal.

## Certificados exportáveis

Um relatório `verified` diz "confie no motor". O certificado exportável
(`src/certificate.mjs`, função `certify`) muda o ônus: ele é um objeto
JSON puro e autocontido que um verificador pequeno e independente
confere sem reexecutar o motor. O verificador é
`checkCertificate` em `src/certificate-check.mjs`, que importa
**somente** `src/rational.mjs` — nada de geometry, radicals, roots,
verify ou pipeline — e nunca lança exceção: devolve
`{valid: true, op, result, diagnostic: 'ok'}` ou
`{valid: false, diagnostic: <código>}`.

```json
{
  "format": "geo-notebook-certificate",
  "version": 1,
  "op": "polygonPerimeter",
  "args": [[["0","0"],["1","0"],["0","1"]]],
  "result": {"radicalSum": [{"base": "2", "coefficient": "1"}],
             "rational": "2",
             "interval": {"lower": "…", "upper": "…", "bits": 64}},
  "status": "verified",
  "claims": ["… afirmações elementares …"]
}
```

As afirmações elementares (`claims`) são identidades conferíveis só
com aritmética racional: `arith` (a∘b = r por multiplicação cruzada),
`compare`, `squaredDistance` e produtos `dot`/`cross` recomputados dos
pontos declarados, `line` (coeficientes recomputados dos dois pontos),
`sum` (soma termo a termo), `sqrtBounds` (lo ≤ √n ≤ hi com lo ≥ 0,
conferido elevando ao quadrado), `notSquare` (√(N/D) não é racional:
N·D estritamente entre dois quadrados inteiros consecutivos),
`radicalTerm` (fator²·base = radicando) e `sideClass` (idem por lado
de polígono, ou fator² = lado² quando o lado é racional). Para cada
operação coberta, o verificador recompõe a conclusão a partir das
afirmações: recalcula contagens de radicandos, coeficientes por classe
de razão quadrada, totais racionais e intervalos compostos, e compara
com o resultado declarado. Se qualquer afirmação for falsa, faltar,
sobrar ou não sustentar a conclusão, o certificado é inválido
(`false_claim`, `claim_mismatch`, `insufficient_claims` ou
`conclusion_mismatch`).

Cobertura do v1: `add`, `sub`, `mul`, `div`, `compare`, `pythagoras`,
`distance` (racional e forma `{"sqrt": …}`), `line`, `triangleArea`,
`angle` (classe), `circleArea`, `circleCircumference`, `polygonArea`,
`polygonPerimeter` (racional e soma de radicais) e
`compareRadicalSums`. Só relatórios `verified` dessas operações ganham
certificado: `certify` recusa os demais status com
`status_not_certifiable` e as operações fora da cobertura com
`op_not_certifiable` — um certificado atesta uma conclusão
verificada, nunca um status. Antes de devolver, o próprio `certify`
passa o certificado pelo verificador independente e lança
`uncertifiable_result` se ele rejeitar.

O que o verificador **não** confere: que a operação pedida era a
certa para o problema de quem pediu, que as entradas descrevem o
objeto real que o solicitante tinha em mente, nem qualquer afirmação
fora do certificado. Ele valida duas coisas, e só: cada afirmação
elementar é verdadeira, e a conclusão declarada segue delas.

Lacunas do v1, registradas: `angleMeasure` está fora — certificar a
medida exigiria do verificador confiar no teorema do resto da série
alternada de Taylor e na identidade de Machin para π, que não são
identidades racionais elementares conferíveis por multiplicação
cruzada; forçar seria trocar prova por confiança. Também fora:
`decideNpc`, `simplify`, `equivalent`, `hypothesis` e as operações
3D/física registradas em verify, que não têm conjunto de afirmações
elementares definido. Sem assinatura criptográfica: o certificado
prova a matemática, não a autoria — autenticidade de origem é outro
degrau.

## Registro de retomada

Base main 16b5f98c80dbf2a584345823edc85358e1482bdc. O clone local falhou
por certificado TLS. Leitura e edição pelo conector GitHub. Arquivos deste
incremento incluem os cinco módulos acima, README.md, docs/nucleo.md,
test/rational.test.mjs e test/verify.test.mjs. Em Node 24.24.0, na raiz,
`node --test` passou primeiro nos 3 testes aritméticos e depois nos 37 da
suíte completa. Navegador ainda sem teste. Para localizar a revisão entregue,
execute `git log --oneline -- src/verify.mjs`.

Próximo incremento sugerido: testar em navegador e adicionar segmentContains
com argumentos A, B, P. Verificar colinearidade e limites inclusivos com
frações. Cobrir extremos, ponto externo colinear, ponto fora da reta e
segmento degenerado (apenas A pertence quando A=B). Manter o contrato v1.

Veja o [guia de recursos matemáticos](matematica/recursos.md) e o [comparador de radicais](matematica/radicais.md) para contratos, limites e exemplos de integração.

## Integração em jogos

O [motor de decisão de NPC](jogos/decisao-npc.md) usa as operações geométricas e a comparação adaptativa de somas de raízes. A política de objetivos e a busca em grafos ficam separadas da aritmética. O [seletor automático e a fila determinística de NPCs](jogos/npc-selector.md) preservam o contrato v1, combinando cancelamento exato, cotas diádicas, momentos dirigidos e fallback. Os certificados de momentos são exportáveis separadamente; o certificado geral v1 não certifica ainda a decisão completa de NPC.

Consulte a [extensão de geometria 3D](geometria-3d.md) para operações
vetoriais, volumes, superfícies triangulares e limites de triagem.

A [extensão de rig e mapas](rig-maps-3d.md) inclui operações de projeção e conversão de coordenadas, tiles/chunks, altitude baricêntrica e deformação contínua.

A [calculadora de física de projéteis virtuais](jogos/projeteis.md) usa cinemática racional, vento relativo, arrasto discretizado, contato contínuo e reflexão de velocidades em jogos.

O [motor de contatos 3D](jogos/contatos-fisica.md) amplia a física com esferas,
superfícies triangulares em translação e resposta a múltiplos contatos,
com estados de revisão explícitos e integração com a fila determinística.

A [dinâmica de jogos](jogos/dinamica-fisica.md) acrescenta corpos rígidos esféricos,
forças, torque, atrito, saltos racionais, voo e montanha-russa virtual;
as simulações numéricas são identificadas explicitamente como aproximadas.

A [geometria procedural de assets](procedural-assets.md) oferece um núcleo
TS e C++17 para lofts fechados por receitas inteiras, geração determinística,
OBJ e malhas compatíveis com a triagem geométrica existente.

O [despachante de NPCs](jogos/npc-dispatch.md) escolhe execução serial ou
paralela e limita os caches por entradas e bytes serializados. As operações
de [terreno e luz](render-effects.md) separam cálculos exatos de integradores
numéricos aproximados.

A expansão de [hidrologia, chunks e Mie](terrain-hydrology.md) acrescenta
quatro operações ao contrato e fila de cálculos independentes em Node.


Os [modelos de CPU/GPU e concorrência](performance.md) usam a aritmética
racional e o contrato v1; verified confirma as operações matemáticas,
não o comportamento do hardware. A sonda C++ separa cronômetro e contadores
reais e informa indisponibilidade explicitamente.
