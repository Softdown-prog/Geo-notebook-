# Geo Notebook — guia de recursos matemáticos

Projeto de Rodrigo Lopes (Softdown / Softload). [Licença](../../LICENSE.md).

O Geo Notebook fornece cálculos determinísticos, operações geométricas e
verificação de resultados para pessoas, agentes e ferramentas de jogos.
Os módulos são independentes de modelos de IA e do renderizador.

| Recurso | Aplicação | Documentação |
| --- | --- | --- |
| Aritmética e geometria exatas | Medidas, proporções, ângulos, áreas e perímetros | [Núcleo e contrato JSON](../nucleo.md) |
| Comparação de somas de raízes | Ordenação de distâncias e custos de caminhos | [Comparador](radicais.md) |
| Cancelamento e limites por momentos | Comparações próximas, certificados e desempenho | [Momentos e busca em lote](radicais-etapa2.md), [certificados](radicais-etapa3.md) |
| Cálculo simbólico | Radicandos estruturados de grande escala e ordem decimal da diferença | [Base comum](radicais-etapa4.md), [multibase](radicais-etapa5.md), [magnitude](radicais-etapa6.md) |
| Geometria 3D | Volumes, malhas, triagem, rig e animação | [Geometria 3D](../geometria-3d.md), [skinning](../skinning-3d.md) |
| Terrenos e iluminação | Geração por chunks, erosão, sedimentos, mistura de cores e parâmetros ópticos | [Terrenos e efeitos](../render-effects.md), [hidrologia](../terrain-hydrology.md) |
| Decisão de NPC | Rotas, custos, workers determinísticos e cache | [Motor de decisão](../jogos/decisao-npc.md), [despachante](../jogos/npc-dispatch.md) |
| CPU, GPU e concorrência | Ciclos equivalentes, gargalos, speedup, DAG e orçamento temporal | [Modelos de desempenho](../performance.md) |
| Economia de jogos | Caixa, estoque, demanda, preço, equilíbrio e simulação de cenários | [Economia](../economy.md) |
| Assets procedurais | Geração determinística e exportação de malhas | [Receitas de geometria](../procedural-assets.md) |

Cada módulo documenta entradas, saídas, domínios válidos e limites. Resultados
inconclusivos não devem ser tratados como igualdade ou como cálculos verificados.
Os relatórios e os certificados são exemplos reproduzíveis do comportamento
da ferramenta. O código próprio preserva os créditos, a licença e as referências
matemáticas utilizadas na implementação.
