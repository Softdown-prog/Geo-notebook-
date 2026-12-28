# AGENTS.md — Geo Notebook

## Identidade e escopo

- Projeto: **Geo Notebook**, caderno geométrico e matemático da Softdown.
- Autor: Rodrigo Lopes (Softdown / Softload).
- Registro de início: 27/12/2026, horário de Brasília.
- Repositório: `Softdown-prog/Geo-notebook-`.

Antes de realizar qualquer alteração, leia este arquivo, o [README.md](README.md), os [termos de licenciamento](LICENSE.md) e a documentação técnica existente. Examine o estado atual do Git e não descarte o trabalho de outro agente.

## Originalidade e proveniência

1. Desenvolva a arquitetura e o núcleo matemático do zero, com código original. Não copie nem traduza código de projetos externos, nem use suas implementações como molde.
2. É permitido estudar matemática clássica, axiomas, teoremas, fórmulas e conhecimentos de domínio público. Registre as referências matemáticas consultadas, distinguindo conhecimento público de implementação própria.
3. Não introduza bibliotecas externas que substituam as operações do núcleo matemático. Qualquer dependência externa deve ser justificada e documentada, com licença compatível; solicite autorização antes de incorporá-la ao produto.
4. Não altere os avisos de autoria, os termos de licença ou o escopo comercial sem orientação expressa do titular.
5. Não apresente recursos planejados como implementados. Registre decisões, limitações e resultados reais, inclusive falhas.

## Direção técnica

- Comece pelo núcleo independente de qualquer IA: aritmética exata, operações com inteiros e frações, álgebra elementar e geometria euclidiana.
- Proponha e registre a linguagem e a arquitetura antes de expandir. TypeScript é uma opção inicial para uso em navegador e Node.js, não uma imposição.
- Separe o núcleo matemático, o verificador, os contratos de integração e a interface do caderno.
- Apresente o Geo Notebook como ferramenta de cálculo, geometria e validação: documente recursos, contratos, limites, certificados e exemplos reproduzíveis, sem organizar a documentação por desafios acadêmicos externos numerados. Preserve a proveniência das fórmulas e referências técnicas usadas.
- O núcleo deve ser reproduzível, verificável e independente de serviços pagos ou de APIs de modelos para realizar cálculos.
- Um agente pode formular hipóteses e solicitar operações; as regras do núcleo, não o modelo de IA, determinam a validade das operações suportadas.
- Evite imprecisão de ponto flutuante em operações que exijam resultados exatos. Identifique explicitamente aproximações, tolerâncias e domínios de validade.
- Diferencie validação numérica, verificação de restrições geométricas e demonstração formal. Não trate um conjunto de exemplos numéricos como prova de um teorema universal.
- Retorne diagnósticos explícitos para entradas inválidas, divisão por zero, hipóteses não demonstradas e regras não implementadas.
- Em contratos estruturados, registre a operação, entradas, regras aplicadas, etapas, resultado, estado da verificação e erros quando presentes.

## Fluxo de trabalho

1. Confira a documentação, a branch atual, o último commit e alterações pendentes.
2. Trabalhe em incrementos pequenos e mantenha as etapas separadas. Não faça grandes refatorações não solicitadas.
3. Implemente e teste a menor unidade funcional antes de expandir. Inclua casos válidos, limites, entradas inválidas e resultados exatos.
4. Execute os testes disponíveis e registre comandos, resultados, arquivos alterados e limitações. Não invente testes realizados.
5. Atualize a documentação de arquitetura e progresso com decisões, justificativas, revisão Git e próximo passo, para permitir retomada por outro agente.
6. Não publique, faça deploy, crie serviços pagos, modifique infraestrutura externa ou altere outros repositórios sem autorização do titular.
7. Nunca grave segredos, credenciais, tokens, dados pessoais ou arquivos temporários no Git. Não envie material privado a serviços externos sem autorização.
8. Preserve o histórico. Faça commits claros somente quando autorizados; nunca reescreva o histórico ou force um push.
9. Ao encerrar, informe o que foi concluído, o que foi verificado, o que permanece pendente e como continuar.

## Ordem inicial de desenvolvimento

- Fase 1: aritmética exata e testes fundamentais.
- Fase 2: álgebra elementar e regras explícitas de transformação.
- Fase 3: construções geométricas e verificação de relações.
- Fase 4: caderno visual, histórico de cálculos e contratos para agentes.
- Fase 5: pesquisa de demonstrações formais, após validação dos fundamentos.

A ordem poderá evoluir mediante decisões documentadas do titular. O escopo inicial não presume que o Geo Notebook seja capaz de resolver teoremas matemáticos complexos.

## Integração com o pipeline de renders da Softdown

O Geo Notebook é a etapa de **Validação** do pipeline de produção de assets da Softdown, cuja ordem é: Estudo/Planta → Validação → Receita → Render → Crítica. A planta matemática de cada peça (proporções, inclinações, distâncias, áreas, ângulos e esquadros) é conferida pelo contrato JSON v1 antes de virar receita; scripts descartáveis e conferência manual não substituem essa etapa.

- `src/pipeline.mjs` é o adaptador dessa etapa. Ele não implementa matemática nova nem altera o núcleo: compõe pedidos do contrato v1 sobre `verify` e devolve relatórios no envelope do contrato.
- Checagens de planta prontas: proporção entre razões (`div` + `compare`), inclinação máxima contra teto racional (ex.: 8/100, os 8% da NBR 9050), distância entre pontos, área de triângulo, classe de ângulo e esquadro pitagórico. O perímetro de polígono é exato mesmo com lados irracionais: a operação `polygonPerimeter` devolve a soma formal de radicais com intervalo certificado, e `checkPerimeter` a utiliza sem degradar para `unsupported`.
- `gateReport` agrega as checagens da planta num relatório de portão. O agente monta as checagens com os valores da planta, chama `gateReport([{name, report}, ...])` e lê `status`, `result` e `diagnostic` do relatório. **Só `verified` com `result` verdadeiro libera a receita.** `verified` com `result` falso significa relação refutada (a mesma semântica do `pythagoras`); qualquer outro status bloqueia a planta, e o diagnóstico registra o motivo.
- As quatro expansões previstas foram implementadas em 28/12/2026 (PR #3, main `5622d64`): `angleMeasure` (medida de ângulo como intervalo racional certificado; `angle` continua só classificando), `circleCircumference` (coeficiente exato de π), `polygonArea` (operação única, shoelace exato) e `polygonPerimeter` exato com lados irracionais. Suíte em 252 testes. Limites registrados: `angleMeasure` é lento em precisão extrema (1024 bits ou mais) e a forma normal de radicais não simplifica √8 para 2√2.
- O pacote de licenciamento da Softdown no Google Drive importa este repositório por versão (a cópia atual é a 0.1.26). A cópia do pacote não acompanha commits automaticamente: ela é atualizada quando uma nova versão do pacote é montada, com a revisão de origem registrada na proveniência.
