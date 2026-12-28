# Parque 2D em tempo real — Geo Notebook

Rodrigo Lopes (Softdown / Softload), 27/12/2026. Base Git
46de7694b6021439e4247c113e5178b48238c326.

Este documento descreve o modo Única. O modo padrão da interface agora usa [necessidades dinâmicas](necessidades.md).

## Decisão de arquitetura

Incrementar o motor de NPC existente sem alterar o contrato decideNpc.
O exemplo usa Canvas 2D, JavaScript ESM e HTML/CSS sem dependências.
Separar o simulador determinístico (testável sem DOM), o desenho e os
controles. A matemática do custo continua no núcleo exato. O movimento
visual interpola segmentos com ponto flutuante; isso não determina a
ordem matemática dos custos.

Usar relógio de simulação fixo de 10 ticks por segundo, rotas orientadas
e decisões somente nos nós, com número máximo de decisões por tick.
Cada segmento leva um número inteiro de ticks proporcional à distância.
Bloquear a entrada de vias fechadas, permitir a conclusão de uma
travessia já iniciada e reconsiderar a trajetória no nó seguinte.
O trânsito entra no custo como função da ocupação dirigida. O controle
de entrada de cada pista usa intervalo mínimo de ticks. Não implementar
colisão física geral ou desvio livre fora da malha de caminhos.

Cada instalação terá FIFO, vagas simultâneas, duração de serviço e
pagamento apenas após conclusão. Fechar a instalação libera quem
aguarda sem cobrar, e deixa concluir serviços em andamento. O custo
previsto da espera será calculado simulando os slots de serviço com
a fila atual. Os NPCs voltam a decidir nos cruzamentos. Um visitante
termina esta visita após satisfazer sua intenção inicial.

## Executar

- Abra `examples/park-live/standalone.html` diretamente no navegador
  moderno após baixar o arquivo; funciona offline, sem servidor.
- Para trabalhar com os módulos separados, execute
  `python -m http.server 8765` na raiz e abra
  `http://localhost:8765/examples/park-live/`.
- Reconstrução do HTML: `node examples/park-live/build.mjs`.
  O empacotador interno suporta apenas os imports relativos e exports
  nomeados usados pelo exemplo. A cópia autônoma inclui os termos de licença.
- `node examples/park-live/report.mjs` imprime o relatório reproduzível.
- `node --test` executa os testes do núcleo e do parque.

## Mecânica implementada

Mapa esquemático original com 14 nós, 17 vias de mão dupla e quatro
instalações. Cada visitante tem intenção de fome, sede ou diversão e
orçamento inicial definido por perfil. O núcleo recebe um retrato do
mundo no começo da etapa de decisões de cada tick. O custo de espera
estimado usa a fila FIFO, os tempos restantes dos atendimentos e a
capacidade, multiplicados por 72/10 unidades de distância por tick.
O custo de trânsito é 9 unidades por visitante em movimento na pista
orientada. São parâmetros de projeto experimental, não constantes físicas.
O custo prioriza a escolha entre instalações compatíveis e acessíveis
pelo orçamento segundo as regras já existentes de decideNpc.

A cada chegada a um nó, executa-se nova verificação. Se a instalação
preferida ou a via seguinte mudar em relação ao plano anterior, registra-se
um recálculo. Uma decisão inconclusiva não autoriza nova travessia;
repete-se a consulta após cinco ticks. São permitidas até 12 decisões
por tick. A alteração de uma via ou instalação invalida os planos dos
visitantes que ainda não saíram de um nó. Quem está em movimento termina
o segmento. A entrada em uma pista respeita intervalo de dois ticks.
Com capacidade reduzida, os atendimentos já iniciados não são cancelados.

O Canvas interpola a posição, diferencia os visitantes pela cor da intenção
e desenha as filas. Selecionar um NPC revela destino, estado, orçamento e
decisões; selecionar estrada ou instalação permite intervir durante a
execução. Há controles de pausa, velocidade, incremento de um segundo,
reinício e entrada de até 128 visitantes. Os indicadores e eventos usam
os dados reais do simulador, não animações predefinidas.

## Dados experimentais

Resultado do relatório gerado em Node v24.24.0, sem dependências.
Tempo é de simulação, não tempo de execução nem medição de FPS.

| Cenário | Atendidos | Segundos simulados | Pico total em fila | Recálculos | Trocas de destino | Decisões verificadas |
|---|---:|---:|---:|---:|---:|---:|
| 24 | 24 | 25,2 | 10 | 8 | 3 | 120 |
| 48 | 48 | 43,2 | 25 | 19 | 4 | 240 |
| 128 | 128 | 103,2 | 74 | 52 | 8 | 640 |
| 48 com intervenções | 48 | 45,5 | 23 | 30 | 19 | 257 |

No quarto cenário, fechou-se a Travessia oeste no tick 36 e liberou-se
no 96. O Bistrô foi fechado no tick 135, liberando NPC-013 e preservando
dois atendimentos já iniciados. Todos os visitantes foram atendidos.
Nenhuma decisão inconclusiva nesses quatro cenários. Foram 2.906,
5.850, 15.671 e 5.688 comparações respectivamente; não houve uso do
atalho de momentos nestes casos. O resultado verifica os custos no
domínio do contrato existente, não demonstra uma solução geral ao
problema 33.

Dados completos em [dados/parque-2d.json](dados/parque-2d.json).
Os testes adicionais verificam determinismo, FIFO, intervalo de entrada,
orçamento, atendimento sem duplicação, interdição durante travessia,
liberação de fila, capacidade e entradas inválidas. Um teste adicional
executa o HTML autônomo em VM JavaScript com DOM/Canvas simulados,
incluindo controles e chamadas de desenho. Resultado total: 88/88 testes
aprovados. O navegador remoto recusou acesso ao servidor local e o
Chromium local estava incompleto; a aparência, os gestos em dispositivos
reais e o FPS ainda não foram verificados em navegador real.

## Limites e retomada

O mapa é fixo; o orçamento e a intenção são iniciais; cada NPC faz
uma visita e desaparece quando atendido. Não há circulação livre,
colisão geométrica, formação física de fila, saída do parque, percepção
parcial, nem atualização de necessidades ao longo do tempo. O replanejamento
acontece nos nós e não no meio de um segmento. O retrato de custo por
tick pode ficar desatualizado dentro desse mesmo tick. Se todas as opções
compatíveis estiverem fechadas, os NPCs aguardam novas condições.
A previsão de espera supõe duração constante e não prevê outras chegadas.
Não existe garantia global de ausência de oscilação ou otimização social.

Próximo passo: validar o HTML em navegador desktop e Android, medir a
duração real das etapas e os FPS, estudar estratégias de cache e
histerese sem mascarar diagnósticos, e ampliar o ciclo de vida para
necessidades que evoluem, visitas sucessivas e retorno à saída.
Nenhuma integração com outros repositórios e nenhum deploy.
