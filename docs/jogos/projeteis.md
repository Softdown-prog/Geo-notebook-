# Calculadora de física de projéteis virtuais

Rodrigo Lopes — Softdown. Incremento de 27/12/2026 (Brasília).
Base: 46899087d913ea2f66c519e8332a175b30929e19.

## Decisões antes da implementação

Criar um núcleo independente de engine para objetos virtuais em jogos,
bolas, partículas e projéteis fictícios, em unidades arbitrárias de
mundo e de tempo. Manter ECMAScript, racionais BigInt e verify v1.
Calcular a posição e velocidade para aceleração constante exatamente;
para vento e resistência do ar, oferecer um modelo de jogo com
aceleração congelada em cada passo, identificando a aproximação
da dinâmica contínua com arrasto. Usar interseção exata por slabs
para deslocamento linear, e caixas de alcance da parábola com
extremos racionais, subdivisão cronológica e testemunhas exatas
para movimento curvo. Se o orçamento se esgotar sem certificado,
parar em revisão, sem atravessar obstáculos silenciosamente.
Adicionar reflexão de velocidade em superfícies virtuais e
um laboratório 2D aberto no navegador. Limitar tamanho das entradas,
passos e trabalho, sem dependências, equipamentos do mundo real,
modelos balísticos de armas ou integração externa.
Fundamentos clássicos: cinemática de aceleração constante, produto
escalar, reflexão de vetores e inclusão de intervalos.

## Estado e operações

Todas as posições, velocidades, acelerações e tempos são strings
racionais; eixos X,Y,Z. A unidade pertence ao jogo: o exemplo visual
usa Y positivo para cima e Z=0. Não há calibração para objetos,
armas, munições ou atmosferas reais. Nenhuma configuração da Unreal
ou de outro repositório é consultada ou modificada.

| Operação verify v1 | Argumentos (em ordem) | Resultado |
|---|---|---|
| projectileVelocity | direção unitária racional, velocidade escalar não negativa | vetor velocidade e módulo |
| projectileAt | estado, aceleração, tempo não negativo | posição, velocidade e módulo |
| projectileStep | estado, ambiente, passo positivo | novo estado e aceleração aplicada |
| projectileImpact | estado, aceleração, duração, opções de colisão | classificação de contato contínuo |
| projectileTrace | estado, lista de ambientes, passo, quantidade de passos, opções de colisão | trajetória e primeiro contato possível |
| projectileBounce | velocidade, normal não nula, restituição, retenção tangencial | velocidade refletida e módulo |

O estado é {position:[x,y,z],velocity:[vx,vy,vz]}. A velocidade
inicial pode ser recebida diretamente da engine, por exemplo
como frações produzidas pelo núcleo. projectileVelocity exige que
a direção já tenha comprimento exatamente um, e escala pelo
módulo solicitado. Uma direção arbitrária não é silenciosamente
normalizada. O resultado speedSquared é exato; speed é string
racional quando a raiz é racional ou {sqrt:"radicando"} nos
demais casos.

Exemplo de chamada:

```js
import {verify} from './src/verify.mjs'
const report = verify({
  version: 1,
  op: 'projectileTrace',
  args: [
    {position:['0','1','0'], velocity:['12','7','0']},
    [{gravity:['0','-5','0'], wind:['3','0','0'], drag:'1/4'}],
    '1/12', 48,
    {boxes:[{id:'parede_virtual', min:['15','0','-1'], max:['15','8','1']}],depth:18}
  ]
})
console.log(JSON.stringify(report,null,2))
```

O núcleo é importável sem dependências Node. O agente recebe
um resultado estruturado e não decide a matemática. A conversão
para floats e unidades da engine deve ser feita explicitamente
na integração futura.

## Dinâmica discreta

Para aceleração constante a, posição p e velocidade v em tempo t:

    p(t) = p + v t + a t²/2
    v(t) = v + a t

A identidade e a composição de dois passos são exatas para a
mesma aceleração. No ambiente virtual, gravity é aceleração de
gravidade, wind é velocidade do ar de jogo e windAcceleration é
uma aceleração adicional configurável (por exemplo, força de
vento simplificada num jogo de bola). Os três vetores têm
padrão zero. drag é um escalar não negativo de inverso do tempo
virtual, padrão zero.

    a_k = gravity + windAcceleration + drag (wind - v_k)

Durante o passo h, usa-se a_k congelada nas equações acima.
Essa é uma regra determinística de jogo, não a solução física
analítica contínua do arrasto; com drag=0 e aceleração
constante, a trajetória volta a ser a cinemática exata.
Com drag>0, o vento atua de acordo com a velocidade relativa;
se drag=0, wind não altera a velocidade, mas windAcceleration
continua sendo uma aceleração configurável.
Impor drag*h <= 1 evita inversão oscilatória da velocidade
relativa ao vento na ausência de outras forças.
Um passo grande demais é inválido e não é corrigido por
subdivisão escondida. Um ambiente na lista vale para todos
os passos, ou informe um ambiente por passo para variar
o vento/gravidade ao longo da trajetória.

O traçado aceita 1–512 passos, guarda cada estado livre e para
no primeiro contato confirmado, possibilidade inconclusiva
ou esgotamento de recursos. Para reutilizar os estados no
contrato de entrada, limita numeradores e denominadores
a 128 dígitos durante a evolução; em caso de crescimento
excessivo retorna review/projectile_precision_budget,
sem arredondar automaticamente. Os operadores isolados
podem produzir frações maiores, como ocorre no núcleo
aritmético. O limite agregado de visitas contabilizadas de
colisão é 65536 por traçado (verificado ao concluir um passo
livre; uma testemunha encontrada é preservada mesmo se
esse contador for excedido). Não é um limite rígido de
tempo de CPU.

## Colisão contínua de um ponto com caixas estáticas

As opções de colisão recebem boxes (0–64 elementos) e depth
(opcional, 0–24; padrão 18). Cada caixa tem id único, min e max
em 3D (min<=max em cada eixo). Entradas com espessura zero
são permitidas. A caixa é fechada, de modo que tangências e
contato inicial contam como contato. A geometria móvel é um
ponto; a visualização usa um círculo apenas como marcador.
Não há raio, penetração em malhas, gravidade variável no
interior do passo ou colisão com superfícies móveis.

- Trajetória linear: calcular exatamente a interseção temporal
  das três faixas de coordenadas de cada caixa (slabs). Escolher
  o menor instante entre todas as caixas e retornar todos os
  obstáculos que contêm o mesmo ponto naquele instante.
- Trajetória quadrática: obter mínimos e máximos escalares
  exatos nos extremos do intervalo e no ponto crítico -v/a,
  quando pertence ao intervalo. Isso produz uma caixa de
  alcance inclusiva.
- Se todas as fronteiras alcançáveis de caixa possuem somente
  raízes racionais ou polinômio constante, a primeira entrada
  no volume fechado ocorre em t=0 ou numa dessas raízes.
  Resolver cada equação a t²/2 + v t + p - limite = 0 pelo
  discriminante racional v² - 2a(p-limite); usar raiz inteira
  para saber se a raiz quadrada é racional. Testar as raízes
  ordenadas no intervalo e selecionar a primeira testemunha
  de contato exata.
- Caso contrário, subdividir cronologicamente o intervalo,
  descartando apenas caixas separadas por alguma coordenada.
  Verificar o ponto inicial do subintervalo; no limite de
  profundidade, procurar uma testemunha racional no ponto
  médio, extremo final e raízes racionais das fronteiras.
  Um testemunho precisa estar dentro de uma caixa, não basta
  a sobreposição das caixas varridas. Os intervalos anteriores
  ao primeiro intervalo retornado foram certificados livres.

O resultado interno tem status clear, hit ou review. Quando hit,
range=[a,b] garante que o primeiro contato está nessa faixa
com uma testemunha dentro dela; a=b é um instante exato.
A witness contém time, state, obstacles e boundaries (normais
das faces de caixa tocadas exatamente pelo ponto testemunha).
Uma testemunha dentro de um volume pode não estar na fronteira
e não possuir normal. Uma parede de espessura zero pode retornar
normais opostas. A aplicação deve escolher uma normal válida
quando apropriado; não há resposta automática a colisões.
Quando review, range limita a primeira **possibilidade** ainda
não excluída, não garante que existe contato nesse intervalo
e não autoriza atravessá-lo. Caso existam mais colisões
posteriores, elas não são examinadas nessa chamada.

O limite de subdivisão é de 8192 visitas por consulta intervalar;
visited conta visitas da árvore temporal, testes de raízes ou
caixas (dependendo do método), não todas as operações aritméticas.
Uma tangência isolada em tempo irracional pode exigir revisão
mesmo que exista contato. O traçado não pula a faixa duvidosa,
nem transforma o resultado em uma posição final válida. O
campo samples contém apenas passos completos certificados
livres; o instante de contato, quando provado, fica em impact.
Os tempos de impact são convertidos para o relógio acumulado
do traçado. O envelope verify.status='verified' significa
execução da regra: a decisão geométrica está em result.status,
inclusive review.

## Reflexão virtual

Decompor a velocidade em componente normal vn = n(v·n)/(n·n)
e tangente vt = v-vn. Se v·n<0 (entrada na superfície),
o vetor de saída é retençãoTangencial*vt - restituição*vn.
Ambos os coeficientes devem estar entre 0 e 1. A normal
não precisa ser unitária. Para um vetor já saindo ou tangente,
não aplicar rebote. Não há momento angular, atrito estático,
massa, gravidade durante a colisão ou deformação do objeto.

## Workers e laboratório visual

projectileBatch em src/queue/projectile-batch.mjs é uma API
Node para 1–1024 pedidos das seis operações, agrupados em
até oito workers (1 = execução serial). O orçamento agregado
é de 8192 passos declarados. Cada worker tem limite V8 de
128 MiB, não limite rígido de RSS. As respostas preservam
a ordem de entrada inclusive para cálculos inválidos; não
há checkpoint ou pool persistente neste incremento.
O cálculo permanece independente dos modelos de IA.

Abra examples/projectile-lab/standalone.html diretamente
num navegador moderno, sem servidor. Os controles permitem
alterar velocidade, gravidade, vento, arrasto, passo, duração
e cenário de bola virtual. Há três presets e saída JSON.
O gráfico usa Number apenas para a visualização das amostras,
não para decidir a física. A biblioteca não depende da UI.
O empacotador interno pré-existente foi generalizado para
os dois laboratórios e os HTML autônomos foram reconstruídos.
O adaptador CH Unreal não foi acessado ou modificado.

```sh
node examples/park-live/build.mjs
node examples/projectile-lab/build.mjs
node --test
node examples/projectile-report.mjs
```

## Resultados experimentais

Node 24.24.0; ambiente de trabalho local, não uma engine de
renderização. [Relatório JSON](projeteis-report.json).

- 1024 trajetórias de aceleração constante, 8192 passos, com
  resultado final idêntico ao cálculo direto.
- 1024 travessias de paredes virtuais finas (metade lineares,
  metade com aceleração no eixo vertical); todos os instantes
  de contato exatos.
- 256 pares de trajetórias com ventos opostos (512 trajetórias):
  simetria horizontal exata, sem ultrapassagem do vento na
  direção testada e alturas idênticas.
- 1024 consultas de contato em lote: quatro workers produziram
  resultados exatamente idênticos aos da execução serial.
  Serial 0,025 s, paralelo 0,117 s; para esse lote pequeno
  a inicialização e a comunicação superaram o ganho de CPU.
- Caso de fronteira irracional com volume: intervalo com
  largura <= 1/131072 unidade de tempo e testemunha racional.
  Parede sem espessura no mesmo instante: review, corretamente
  sem alegar ausência de colisão.
- Teste de UI executa o HTML autônomo com DOM e Canvas simulados,
  incluindo presets, entrada inválida e contato no meio de um
  único quadro. Foi tentado Chromium real via Playwright, mas
  o executável instalado como wrapper aponta para um binário
  ausente (/usr/lib/chromium/chromium), e o navegador do
  Playwright também não estava instalado; não houve verificação
  visual real. Nenhuma instalação externa foi realizada.

Próximas etapas: redução conservadora de intervalos de contatos
irracionais, círculos/esferas virtuais e raio de colisão,
integração com malhas estáticas, resposta de múltiplos contatos,
interpolação visual e adaptadores de unidades por engine.

Suite final: 163/163 testes aprovados, 13 novos (núcleo,
workers e interface). Sem dependências novas, serviços pagos
ou mudanças em outros repositórios. Arquivos principais:
src/projectile.mjs, src/verify.mjs,
src/queue/{projectile-batch,projectile-worker}.mjs,
examples/projectile-report.mjs, examples/projectile-lab/,
examples/build-standalone.mjs, empacotamento do parque e
test/{projectile,projectile-ui,projectile-batch}.test.mjs.

## Expansão posterior

O [motor de contatos 3D](contatos-fisica.md) acrescenta colisões contínuas de
esferas e triângulos em translação e impulsos simultâneos. A trajetória
acelerada de projectileTrace continua independente neste incremento.
