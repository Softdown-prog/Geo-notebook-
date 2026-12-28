# Dinâmica de jogos, saltos, voo e montanha-russa virtual

Rodrigo Lopes — Softdown. 28/12/2026 (Brasília).
Base main: b69b3ff97f958c6f26ef687e2685d573bb199e73.

## Decisões antes de implementar

Preservar o motor racional de contatos contínuos. Para dinâmica com
rotação, raízes, normalização e arrasto quadrático, adicionar um segundo
núcleo numérico explicitamente aproximado, em ECMAScript puro.
O contrato v1 registra método, passos, diagnósticos e modelo físico;
não usar resultados aproximados como certificados racionais.
Representar corpos rígidos por esferas de colisão, orientação por
quatérnions unitários e inércia diagonal no referencial local.
Integrar forças, gravidade e momento angular, aplicando impulsos
normais e tangenciais de Coulomb em pares e planos estáticos.
Usar grade espacial determinística para eliminar pares distantes,
subpassos limitados e revisão quando ultrapassado o orçamento.
Não substituir detecção contínua por alegações de exatidão da
detecção discreta. Reusar o lote de workers para cenas independentes
com orçamento de trabalho proporcional aos corpos e passos.
Para saltos, manter solução analítica racional com pouso à mesma
altura. Para voo estilizado, integrar aceleração, vento, arrasto e
sustentação de direção prescrita. Para montanha-russa virtual,
usar amostras de tangente e curvatura da via e energia cinética
por segmento com gravidade, arrasto, sustentação e resistência
de rolamento; calcular aceleração centrípeta e carga aparente
no modelo, não liberar projeto real de engenharia.
Sem bibliotecas externas, dados de equipamentos nem serviços pagos.
Conceitos clássicos: leis de Newton, momento angular, energia,
produto vetorial, quatérnions, atrito de Coulomb e cinemática.

## Operações v1

Use `verify({version:1,op,args})` de src/verify.mjs.
A nova família aproximada aceita números JSON finitos ou strings
racionais, convertidas para Number. A família exata continua
aceitando racionais em strings. Todos os valores usam unidades
compatíveis de um mundo virtual e eixo vertical Z. A regra
`verified` confirma que o contrato foi executado; o campo model
informa se a dinâmica é exata ou aproximada. Em review, o cálculo
não autoriza ignorar o diagnóstico.

| Operação | Argumentos | Saída |
| --- | --- | --- |
| physicsRigidSceneStep | scene, dt, steps, iterations | corpos, velocidades angulares, tempo, estatísticas e diagnóstico |
| physicsJump | {position, velocity, gravity} | ápice, tempo no ar, altura, pouso, velocidade de aterrissagem exatos |
| physicsFlightTrace | flight, dt, steps | amostras, estado final, complete, landed ou review |
| physicsCoasterTrace | track | estado final e amostras locais da via, complete, stalled ou review |

### Corpos rígidos e atrito

scene: bodies (1–2048), planes (0–8), gravity (padrão [0,0,-9.8])
e acceleration adicional (padrão zero). Cada corpo precisa de id
(único, 1–64 caracteres), position, mass positiva e radius positivo
(raio mínimo 0,0001); velocity, force, torque (todos em coordenadas
globais), orientation [w,x,y,z] (local→global, normalizada), inertia
(matriz diagonal expressa por três momentos principais positivos),
angularVelocity ou angularMomentum, friction e restitution são
opcionais. A esfera homogênea tem I=2mr²/5 por padrão.
As inércias personalizadas devem satisfazer as desigualdades
triangulares dos momentos principais. Elas não alteram o proxy de
colisão esférico. O estado retornado usa angularMomentum, e pode ser
reapresentado sem o campo angularVelocity. O campo separado
angularVelocities informa ω no referencial global.

Um corpo pode ter até oito loads, com offset local relativo ao
centro de massa e force global. O torque aplicado é torque
+ Σ(R·offset × force); a força total inclui as cargas. As forças
e os torques são mantidos durante os subpassos e os offsets giram
com o corpo.

Cada plano tem id, normal não nula (normalizada), offset (distância
orientada ao longo da normal unitária), friction e restitution.
O semiespaço permitido é n·p ≥ offset + radius. Os planos são estáticos.
Os coeficientes de atrito e restituição vão de 0 a 1; o par usa o menor
dos dois, e os padrões são 0,5 e 0 respectivamente.

dt de 0,000001 a 0,25, steps inteiro de 1 a 256, iterations inteiro
de 1 a 32. O passo de translação livre é p += v·dt + a·dt²/2,
v += a·dt, com a = gravity + acceleration + F/m.
L += torque·dt. Para uma orientação R, ω=R I_local⁻¹ Rᵀ L.
A orientação é avançada por um incremento de quatérnion normalizado
proporcional a [1, ω·dt/2], aplicado à esquerda. A rotação permanece
unitária até erro numérico, mas dinâmica de inércia anisotrópica
e torque variável são aproximadas (orientação congelada no
cálculo de ω de cada passo). Sem torque, L é mantido; não se
garante conservação exata da energia de rotação.

A grade espacial tem células de largura 2*max(radius), testa
27 vizinhanças por corpo e visita cada par uma vez. Os corpos e
planos são ordenados por id; cada par de esferas sobrepostas ou
tocantes nas posições previstas gera contato, assim como cada
contato com plano. Se r é o braço do ponto, a velocidade de
contato é v+ω×r. O incremento de impulso normal usa a massa efetiva
translacional e rotacional, com impulso acumulado não negativo.
O impulso tangencial acumulado é projetado no disco de Coulomb
||jt|| ≤ μ·λn. Impulsos opostos aplicados aos corpos alteram
v por J/m e L por r×J. O solucionador também ajusta posições
separadamente para reduzir penetração (fração 0,8, margem 1e-7).
A correção não é uma resolução exata de todas as penetrações
e não conserva necessariamente energia ou momento angular em
contatos penetrados. O modelo possui apenas um coeficiente de
atrito; não inclui resistência de rolamento nem atrito torsional
específicos do corpo rígido.

O resultado reporta maxPenetration **antes** da correção,
maxNormalResidual (velocidade normal após os impulsos contra
o alvo de restituição) e maxFrictionExcess (excesso sobre o
disco de Coulomb). Esses diagnósticos não certificam convergência
global do problema de atrito, e não atestam ausência de penetração
residual. O avanço é recusado se o resíduo normal exceder 1e-5
ou o excesso de atrito 1e-7, se o deslocamento de um corpo
em um passo superar metade do raio, a rotação estimada superar
0,5 rad, houver centros coincidentes ou se o orçamento numérico
ou de pares esgotar. Mantém-se o estado anterior ao passo recusado.
A restrição de deslocamento é uma heurística, **não** um certificado
de CCD: colisões rápidas e de raspão ainda exigem a família racional
physicsSphereSweep/physicsSceneStep (movimento linear), ou uma
futura integração de colisão contínua acelerada e rotacional.
Não há malhas de colisão rotacionais, corpos cinemáticos móveis
ou restrições de juntas neste módulo.

Limites: 131072 corpo-passos por requisição, 200000 pares
candidatos e 8192 contatos por passo; 2000000 candidatos e 65536
contatos somados nos passos concluídos. Números e componentes de
estado devem ser finitos e limitados a 1e8. O orçamento pode
encerrar cenas densas antes do número pedido de passos.

### Saltos exatos

O objeto de entrada usa position e velocity de três racionais;
gravity é o módulo positivo da aceleração vertical para baixo.
velocity[2] deve ser positiva. Para v_z inicial e módulo g,
t_ápice = v_z/g, altura = v_z²/(2g), t_pouso = 2v_z/g.
O pouso volta à cota inicial; deslocamentos horizontais são
v_x·t e v_y·t. Exemplo:

```json
{"version":1,"op":"physicsJump","args":[{"position":["0","0","0"],"velocity":["2","0","4"],"gravity":"8"}]}
```

Resultado: ápice em 1/2 unidade de tempo, altura 1, pouso em 1,
posição (2,0,0). Válido sem ar, com gravidade uniforme, mesma
altura de lançamento e pouso e sem obstáculos. Diferentes
alturas e forças variáveis podem ser investigadas com flightTrace.

### Voo e aerodinâmica estilizada

flight exige position, velocity, mass; aceita gravity (padrão
[0,0,-9.8]), thrust global, acceleration global, aero e landingZ
(opcional). aero: wind (vetor), drag e lift (coeficientes não
negativos, padrão zero), liftAxis (direção global normalizada,
padrão [0,0,1]). Para velocidade relativa u=v−wind:

    F_drag = −drag · ||u|| · u
    F_lift = lift · ||u||² · dir
    dir = normalização da projeção de liftAxis no plano perpendicular a u

Se a projeção ou u for nula, a sustentação é zero. Os coeficientes
são agregados de jogo, não coeficientes adimensionais de uma
aeronave real nem medições aerodinâmicas. A aceleração resulta
da soma das forças/massa mais gravity e acceleration. RK2
(ponto médio explícito) integra posição e velocidade. dt igual
ao contrato rígido, 1–512 passos. O limite de estabilidade
baseado na intensidade de arrasto/sustentação e de estado
numérico provoca review para pedir menor passo. Não representa
separação de fluxo, estol aerodinâmico, turbulência, controle
de atitude ou escoamento computacional. Pouso opcional no plano
horizontal usa a parábola de posição do passo, buscando sua
primeira interseção descendente inclusive se houver mínimo
interior. Tempo e velocidade no evento são aproximados.
Partida em repouso ou descendo sobre o plano é landed; posição
abaixo do plano é inválida.

### Via de montanha-russa virtual

track exige mass, speed inicial não negativa, segments (1–256),
gravity opcional não nula, rolling (0–1) e aero (mesmo contrato
de voo). Cada segmento tem length positiva, tangent não nula
(normalizada) e curvature vetorial (padrão zero), perpendicular
à tangente e com length*||curvature|| ≤0,25. São amostras locais
de movimento em via prescrita e não uma spline montada nem
validação geométrica de continuidade entre segmentos.

Para velocidade s, tangente T e vetor curvatura K, a aceleração
normal é s²K. A aceleração de apoio é s²K menos a componente
transversal de (gravidade + força aerodinâmica/massa).
A carga aparente reportada é a norma desse apoio dividida pela
norma da gravidade. A aceleração tangencial é a projeção
das acelerações livres sobre T menos rolling vezes a norma
do apoio. A força resistente depende do vento relativo.
Cada segmento congela essa aceleração no início e usa
s_saida²=s_entrada²+2a·length com tempo pela velocidade média.
Se a velocidade chega a zero, retorna stalled no ponto estimado
sem simular movimento reverso ou reinício. Segmentos menores
reduzem o erro de congelamento; não há previsão de separação
do trilho, trem articulado, geometria de trilhos, controle ou
validação de segurança. Curvas, lombadas, descidas, subidas
e vento são parâmetros de jogos, não cálculos para construção
ou operação de atrações reais.

### Workers

O módulo src/queue/projectile-batch.mjs preserva projectileBatch
e exporta physicsBatch como alias. Todos os quatro contratos
novos entram no mesmo registro e workers Node. Continua
o limite de 1024 solicitações, 1–8 workers, 8192 passos de
trajetórias/eventos estimados e 128 MiB de old generation por
worker, que não limita a memória total. Para cenas rígidas
o trabalho de admissão é soma de bodies*steps*iterations
(máximo 4194304); os limites de pares e contatos também
são aplicados em cada cena. Este é um orçamento heurístico,
não uma medição de memória/CPU exata. A ordem dos resultados
é estável e os workers executam o mesmo núcleo do serial.
A IA pode preparar lotes, decidir quando reduzir dt e
organizar dependências entre cenas. Nenhum modelo gera
velocidades ou decide o resultado numérico. Não se divide uma
cena acoplada entre workers: não haveria resolução correta
de contatos entre partições independentes.

## Experimentos e retomada

Reprodução, Node 24.24.0, sem instalar dependências:

    node --test
    node examples/game-dynamics-report.mjs
    node examples/park-live/build.mjs
    node examples/projectile-lab/build.mjs

Suíte final: **196/196 testes aprovados**, incluindo 19 novos.
Relatório [JSON](dinamica-fisica-report.json):

- Uma cena com 2.048 esferas, 1.024 pares em impactos elásticos,
  dois passos, 2.048 candidatos testados e 1.024 contatos
  resolvidos. Tempo local: 0,172 s; resíduo normal máximo
  4,44e-16. As posições foram estabilizadas de forma aproximada.
- 16 cenas independentes, 4.096 corpos, 65.536 corpo-passos,
  33.792 ocorrências de contato (incluindo contatos repetidos
  com o plano) e 65.536 candidatos, combinando impactos de pares
  com rolamento induzido por atrito. Serial: 1,566 s;
  quatro workers: 0,781 s. Resultados estruturados idênticos
  em deepEqual, aproximadamente 2,01 vezes mais rápido nesta
  máquina e neste lote; sem promessa de taxa de quadros nem
  extrapolação para cenas densas ou hardware diferente.
- 256 saltos analíticos e 64 trajetórias com arrasto, além
  de um salto simulado sem ar e um caso com vento, arrasto e
  sustentação. O primeiro reproduz aproximadamente o tempo
  analítico; o segundo altera o tempo e a posição de aterrissagem.
- Dois percursos virtuais de 48 amostras e distância 12: sem
  resistência, velocidade final aproximada 5,007; com vento
  contrário, arrasto, rolamento e sustentação, 2,858.

Arquivos novos: src/dynamics-math.mjs, src/rigid-dynamics.mjs,
src/game-motion.mjs, test/game-dynamics.test.mjs,
examples/game-dynamics-report.mjs e este relatório. Integração
em src/verify.mjs, src/queue/projectile-batch.mjs, README e
documentação anterior. HTMLs existentes foram reempacotados
para manter a versão do verificador; testes de UI usam ambientes
simulados, sem inspeção em navegador real nesta etapa.
Licença e histórico não alterados.

Próximos incrementos propostos: integrar detecção contínua
acelerada e rotacional com os impulsos; melhorar resolução
de pilhas de corpos com atrito; colisores convexos e articulações,
fricção estática/dinâmica separadas, árvore espacial para tamanhos
muito diferentes, aerodinâmica orientada pelo corpo e
via contínua parametrizada com amostragem adaptativa.
