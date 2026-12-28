# Parque Geo 2D com necessidades dinâmicas

Base 1b3132d35fb6d99668b2d690e3d0788c272fa43d, 27/12/2026.
A lógica temporal fica no simulador ESM. O contrato decideNpc existente
já ordena as necessidades elegíveis quando a intenção não é fixa.
Manter a visita única como controle experimental e separar vendas de
visitantes concluídos permite comparar os dois modos sem alterar o núcleo.

## Uso e regras

Baixe [standalone.html](../../examples/park-live/standalone.html) e abra
em navegador moderno. O modo Dinâmica começa com NPC-001 selecionado.
Toque em outro visitante para ver as três barras, destino, compras e saldo.
A troca de modo ou população reinicia o cenário. O modo Única preserva
o estudo anterior. Na API, use `new ParkSimulation({count:48,dynamic:true})`.
O padrão da API continua sendo visita única.

- A cada segundo individual após entrar, cada necessidade cresce de
  2 a 6 pontos até 100, inclusive em fila e durante atendimento.
  Os perfis são determinísticos. A intenção inicial vale 72 pontos.
- A partir de 35 pontos, uma necessidade participa da decisão. Enquanto
  há um plano, as alternativas perdem oito pontos na comparação para
  reduzir oscilações. Empates usam o custo do núcleo. A margem não
  modifica os níveis reais. O NPC só reconsidera o plano nos nós.
- A fila mantém a ordem de chegada. A conclusão desconta o preço e
  zera somente a necessidade atendida. A próxima decisão fica livre da
  margem do plano anterior. Cada visita termina após três compras ou
  quando o saldo fica abaixo de R$ 2, preço mínimo do mapa fixo.
  Orçamentos iniciais de R$ 8 e R$ 15 e demais parâmetros são escolhas
  experimentais. Se faltar destino elegível, o visitante aguarda.
- finished conta pessoas que encerraram a visita. stats.served conta
  atendimentos. changes inclui trocas de intenção entre compras.
  reroutes mede mudanças de destino ou próximo segmento dentro do plano.
  Uma mudança pode contar nas duas métricas.

## Experimentos reproduzíveis

Na raiz com Node 24, execute `node examples/park-live/build.mjs`,
`node --test` e `node examples/park-live/dynamic-report.mjs`.
O último reproduz [os dados](dados/necessidades.json). O vetor purchases
conta pessoas por número de compras, começando em zero.

| Cenário | Tempo simulado (s) | Pico em filas | Compras | Trocas de intenção | Decisões verificadas |
|---|---:|---:|---:|---:|---:|
| 24 | 81,5 | 11 | 68 | 48 | 378 |
| 48 | 151,2 | 31 | 138 | 98 | 786 |
| 128 | 349,2 | 104 | 369 | 263 | 2153 |
| 48 com fechamento e ampliação | 103,0 | 22 | 138 | 123 | 1102 |
| 48 só com ampliação | 88,8 | 24 | 138 | 98 | 788 |

No quarto cenário, aos 20 s, a Fonte Azul fechou, liberou 11 pessoas
da fila e a via Sul oeste foi bloqueada. Aos 35 s ambas reabriram e a
fonte recebeu três vagas. No quinto, só a capacidade mudou aos 35 s.
As cinco execuções terminaram com todos os visitantes e zero decisões
inconclusivas. O ganho observado depende da configuração do parque.

No teste isolado com um NPC, aos 6 s a sede atingiu 95 e a fome 82.
No nó top ele substituiu o Bistrô pela Fonte Azul. Aos 18,2 s concluiu
o atendimento e retomou a intenção de comer.

## Verificação e limites

93 testes passaram no Node 24.24.0. O teste do HTML em VM detectou uma
referência incorreta no indicador de conclusão, corrigida antes da
execução final. DOM e Canvas simulados cobrem controles e barras.
Não houve validação visual em navegador real nem medição de FPS.
O relatório anterior permaneceu idêntico. Filas acima de 28 usam pontos
compactos. Não há desistência espontânea, saída física ou garantia de
conclusão sob bloqueios persistentes. O próximo teste deve comparar
tempos de espera por perfil e avaliar congestionamento na fonte.

Arquivos em examples/park-live incluem needs.mjs, simulation.mjs,
dynamic-report.mjs, app.mjs, renderer.mjs, index.html, style.css e
standalone.html. Testes em test/dynamic-needs.test.mjs e test/park-live.test.mjs.
A geometria deste exemplo permanece plana. Para uma futura etapa 3D,
separar vetores racionais, determinante orientado e volume de tetraedros
com casos coplanares antes de considerar integração com malhas.
