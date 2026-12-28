# Fila geométrica de peças articuladas

Base 60d2978832378dcc3405020e09d627575a0d23b5, Rodrigo Lopes / Softdown.
Usar Node worker_threads para executar intervalos independentes sobre a
árvore completa de uma pose. Ordem de execução separada da ordem de redução.
O agente recebe descritores dos blocos e pode priorizar partes ou pausar.
A validade geométrica permanece sob controle do núcleo. Persistir resultados
por bloco para retomar após interrupção. Nenhum serviço externo necessário.

> A etapa seguinte adiciona [movimento contínuo, esqueletos e limites de memória](motion-3d.md). Os trabalhos anteriores permanecem compatíveis.

## Execução local com Node 24

Na raiz, gere o exemplo e pause depois de sete blocos. Depois execute
o mesmo trabalho com dois workers e o mesmo arquivo de estado.

```sh
node examples/organic-report.mjs --job > criatura.job.json
node examples/queue-check.mjs criatura.job.json criatura.checkpoint.json 1 7
node examples/queue-check.mjs criatura.job.json criatura.checkpoint.json 2
node examples/organic-report.mjs
node --test
```

A CLI emite JSON e sai com 0 para candidato, 1 para pausa, revisão
ou colisão e 2 para erro. O exemplo tem uma colisão intencional.
O campo complete indica se todos os blocos foram processados.
A decisão por pose permite isolar os quadros defeituosos. Um reject
impede a liberação do conjunto. Para considerar o lote candidato,
exija complete e decision igual a candidate.

## Entrada e articulações

O objeto job tem parts e poses. Cada peça tem name único, mesh no
[formato de renderCheck](render-3d.md) e, opcionalmente, parent com
índice de uma peça anterior. Cada pose contém uma matriz afim 4×4 por
peça, na ordem de parts. Matrizes relativas ao pai são compostas com a
transformação mundial dele. Para definir um pivô, posicione a origem
local na articulação ou inclua as translações de ida e volta na matriz.
Cada peça precisa ser fechada e conexa. A fila recebe JSON. A CLI
mesh-check anterior continua disponível para arquivos OBJ individuais.

As faces de peças diferentes recebem espaços de índices disjuntos.
Cada bloco consulta a árvore de toda a pose. O menor índice de peça,
depois o menor índice de face, define quem testa cada par. Contatos
entre peças, inclusive tangências, levam a reject. O primeiro exemplo
por par e tipo é mantido no relatório. inside_sample indica um ponto
da primeira peça dentro da segunda pelo teste de paridade de raios.
Isso permite detectar encaixe total mesmo sem cruzamento superficial.
Raios em arestas e vértices são repetidos em outras direções. Ambiguidade
persistente, orientação negativa, normais não unitárias ou saturação
de um bloco levam a review. Não há tolerância para encaixes intencionais.
O teste cobre poses discretas e pode perder contatos entre quadros.

## Agente e workers

```js
import {inspect,localAgent} from './src/queue/coordinator.mjs'
const result=await inspect(job,{
  workers:2,blockSize:512,checkpoint:'criatura.checkpoint.json',
  agent:localAgent
})
```

O agente padrão treina um perceptron inteiro em ordem canônica sobre
o histórico deste trabalho. Usa peça, faixa de faces e pose para dar
prioridade a regiões com contato ou varredura parcial. Começa sem dados
e desempata pelo ID. Agrupa até oito tarefas da mesma pose. É um modelo
local simples de ordenação. Não há validação de ganho de desempenho
ou treinamento com assets privados.

Um agente externo pode substituir localAgent por uma função assíncrona
que recebe cópias de pending, history e parts e devolve {ids:[...]}
com 1 a 64 IDs pendentes distintos, ou {pause:true}. O agente não
recebe acesso ao caminho do checkpoint pelo contrato nem decide a
classificação. O adaptador executa no processo coordenador e deve ser
código confiável. Para modelos externos, valide a resposta como dados.
O coordenador distribui as tarefas, grava lotes concluídos e reduz
resultados em ordem de ID. Um worker com entrada inválida interrompe
o processamento sem aceitar o lote defeituoso.

## Retomada e limites

O estado inclui versão, entrada e tamanho de bloco vinculados por SHA-256,
resultados por ID e soma de controle. A gravação usa arquivo temporário
no mesmo diretório e renomeação. Use armazenamento local confiável.
A soma identifica corrupção acidental. Não autentica um escritor hostil.
Um arquivo .lock com PID impede dois coordenadores simultâneos. Se o
processo for encerrado abruptamente, confirme que o dono terminou antes
de remover um lock residual. Um lote ainda não gravado pode ser refeito.
Para mudar a entrada ou blockSize, use outro checkpoint.

São permitidos 1 a 8 workers, 1 a 8192 faces por bloco, 32 peças,
256 poses e 50 mil blocos por trabalho. Cada bloco limita a busca a
100 mil pares detalhados. Para repetir um bloco saturado, diminua o
tamanho e inicie outro estado. O particionamento divide os testes de
contato. Cada worker mantém a entrada e a árvore da pose atual em RAM.
Os limites por malha da etapa anterior continuam valendo. Comece com
um worker em máquinas com pouca memória. Não foi medido o pico de RAM
na VPS. Nenhum serviço de renderização foi acionado.

## Evidência e retomada do desenvolvimento

[Relatório](organic-report.json) em Node 24.24.0. A criatura procedural
tem tronco curvo com 9216 faces, cauda com 240 e ponta com 160. São
formas sintéticas arredondadas para coordenadas inteiras. Em três poses
foram 60 blocos. As duas primeiras foram candidatas. Na terceira houve
contato das faces 8304 e 46 do tronco e cauda e uma amostra da ponta
dentro do tronco. A execução retomada após sete blocos foi igual à
serial contínua. O toro de 9216 faces completou 18 blocos e 60304 pares.
A suíte encontrou uma referência antiga à contagem de normais após
a separação de prepareSurface. Corrigida a referência e regenerado
o HTML autônomo do parque, passaram 112 testes. O relatório anterior
de superfícies foi reproduzido sem diferenças.

Código em src/queue/{coordinator,worker,pose}.mjs e src/surface.mjs.
Testes em test/queue3d.test.mjs. Geração e CLI em examples/organic.mjs,
examples/organic-report.mjs e examples/queue-check.mjs. Próximos passos
são medir memória com malhas reais autorizadas e tratar movimento entre
poses e zonas explícitas de contato permitido nas articulações.
