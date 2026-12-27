# Geo Notebook — catálogo de problemas de pesquisa

Registro: 27/12/2026, horário de Brasília.
Projeto de Rodrigo Lopes (Softdown / Softload). [Licença](../../LICENSE.md).

Objetivo autorizado pelo titular: investigar problemas de geometria computacional
e matemática de jogos, com implementação independente. O catálogo registra o
estado encontrado nas fontes na data acima, não reivindica resultados inéditos.

## Problemas acadêmicos em aberto

Os identificadores TOPP são os do [The Open Problems Project](https://topp.openproblem.net/).

| Ordem | Problema e questão ainda em aberto | Aplicação e primeiro recorte |
| --- | --- | --- |
| 1 | [TOPP 33 — somas de raízes quadradas](https://topp.openproblem.net/p33). Limites justos para a separação mínima não nula de duas somas; a comparação geral em tempo polinomial no tamanho em bits também permanece em aberto. | Comparar comprimentos de caminhos e medir separação; [pesquisa ativa](problema-33.md). |
| 2 | [TOPP 11 — união de triângulos](https://topp.openproblem.net/p11). Algoritmo verdadeiramente subquadrático para calcular apenas a área da união de triângulos arbitrários no plano. | Silhuetas, máscaras, composição de assets e sombras. Começar com interseção e união exata de poucos triângulos racionais. |
| 3 | [TOPP 22 — caminhos com poucos segmentos](https://topp.openproblem.net/p22). Algoritmo exato em tempo subquadrático para minimizar a quantidade de segmentos retos entre obstáculos poligonais gerais. | NPCs e veículos. Começar com domínio restrito e comparar com busca exaustiva. |
| 4 | [TOPP 64 — abertura de policubos](https://topp.openproblem.net/p64). Existe uma estrutura de cubos unidos face a face, de gênero zero (superfície sem alças), que não possa ser planificada por cortes nas arestas da grade, em uma peça conectada sem sobreposição interior? | Assets modulares e planificação de superfícies. Começar com policubos pequenos em grade inteira; verificar a área e a não sobreposição. |
| 5 | [TOPP 17 — reconhecimento de grafos de visibilidade](https://topp.openproblem.net/p17). Decidir em tempo polinomial se um grafo com ciclo de contorno indicado é realizável como visibilidade de vértices de um polígono simples. | Geração e reconstrução de mapas. Primeiro testar a visibilidade direta e o contorno de polígonos fornecidos. |

A prioridade é uma decisão de projeto, sujeita a revisão. Os enunciados
restritos devem ser mantidos ao comparar resultados com a literatura.
Resolver uma instância, encontrar uma aproximação ou melhorar um benchmark
não resolve a questão geral. Em especial, o caminho euclidiano mais curto
entre obstáculos no plano tem algoritmos conhecidos e a questão específica
[TOPP 21](https://topp.openproblem.net/p21) foi resolvida. Não confundir com TOPP 22.

## Desafios aplicados (com resultados já publicados)

| Desafio | Projeto beneficiado | Primeiro recorte e critério |
| --- | --- | --- |
| Colisão contínua entre corpos em movimento | Terrania, City Horizon, CH Blender | Discos 2D em movimento linear; certificar contato e instante. Depois polígonos e superfícies. Medir falsos negativos, falsos positivos e latência. |
| Navegação de vários agentes | Terrania, Lan House Simulator | Instâncias finitas com corredores e cruzamentos. Validar ausência de conflitos espaço-temporais, custo e latência. |
| Empacotamento de sprites/atlas | CH Blender, Asset Forge 2D | Retângulos inteiros com margem e rotação de 90°, medir área ocupada e verificar interseções. |
| Ordenação de profundidade e oclusão | Jogos isométricos e 2D pré-renderizados | Objetos com regiões de profundidade, ciclos de oclusão e divisão em partes; medir erros de visibilidade. |
| Triangulação ótima de malhas | CH Blender, City Horizon | Triangulação plana de peso mínimo (soma de comprimentos de arestas), distinguir validade da malha e função objetivo. |
| Iluminação dinâmica eficiente | Jogos 3D em tempo real | Cenários pequenos com referência de alta amostragem; medir erro visual, memória e tempo por quadro. |

Não são enunciados de conjecturas em aberto. A otimização geral pode ter
dificuldade computacional já demonstrada (por exemplo, triangulação de
peso mínimo é NP-difícil) ou envolver compromissos práticos de qualidade.
O objetivo é produzir implementações e dados experimentais próprios.

## Fontes consultadas para classificação

- [Catálogo TOPP](https://topp.openproblem.net/) e fichas individuais acima.
- [Wang et al., benchmark de colisão contínua, ACM TOG 2021](https://doi.org/10.1145/3460775).
- [Chen et al., robustez de colisão de superfícies paramétricas, SIGGRAPH 2026](https://xw-c.github.io/publication/sig26/).
- [Combrink et al., planejamento multiagente em tempo contínuo, 2026, preprint](https://arxiv.org/abs/2608.08175).
- [Mulzer e Rote, complexidade da triangulação de peso mínimo, 2008](https://arxiv.org/abs/cs/0601002).
- [Graphics & Visualization, material universitário sobre atlas](https://graphics.cs.aueb.gr/cgvizbook/slides/CGVIZ_Chapter_14.pdf).
- [Held, material universitário de computação gráfica sobre ordenação de profundidade, 2025](https://www.cosy.sbg.ac.at/~held/teaching/einfuehrung_graphik/cg_study.pdf).
- [Křivánek e Colbert, amostragem filtrada para sombreamento em tempo real, 2008](https://doi.org/10.1111/j.1467-8659.2008.01252.x).

As referências estabelecem contexto e estado da pesquisa. Não importar
implementações, datasets ou ilustrações externas para este repositório.
Documentar data, fontes, hipóteses, domínio, prova de correção quando
disponível, testes, contraexemplos, métricas e revisão Git de cada estudo.
