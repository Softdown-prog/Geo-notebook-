# Física de contatos de esferas e triângulos

Rodrigo Lopes — Softdown. Incremento de 28/12/2026 (Brasília).
Base: 7d6a8a9248510759317b76bae3b8d7b056aa370c.

## Decisões antes da implementação

Ampliar o núcleo racional sem alterar os contratos de projéteis anteriores.
Usar esferas com raio positivo e triângulos não degenerados, aceitando
translação linear de todos os elementos ao longo de cada passo.
No referencial relativo, decompor a distância de ponto a triângulo
em face, arestas e vértices; os domínios das projeções são restrições
lineares em tempo e as distâncias quadradas são quadráticas.
Resolver raízes racionais exatamente e encerrar as demais em
intervalos racionais comprovados. Não tratar uma testemunha posterior
como instante exato de impacto.

Para múltiplos contatos, aplicar impulsos normais simultâneos usando
massa inversa, restituição e complementaridade unilateral. Em
sistemas pequenos, testar conjuntos ativos com eliminação racional;
em maiores, iteração de Gauss-Seidel projetada com orçamento.
Somente aceitar velocidades que satisfaçam as restrições e a
complementaridade exatas. Em seguida, organizar uma cena de esferas
dinâmicas/cinemáticas e triângulos cinemáticos em eventos de contato;
parar no último estado seguro em caso de intervalo não exato,
penetração inicial ou orçamento. Sem dependências externas, sem
calibração de objetos do mundo real, sem rotação, atrito ou motores
externos neste incremento. Conceitos matemáticos clássicos: projeção
ortogonal, coordenadas baricêntricas, equações quadráticas, impulso
e sistemas lineares complementares; implementação própria.

## Contrato v1

Todas as grandezas são coordenadas e unidades virtuais consistentes.
Use strings racionais (por exemplo, "3/2"), posições e velocidades
com três componentes. Os tempos incluem ambas as extremidades.
O envelope mantém `{"version":1,"op":"...","args":[...]}` e a função
`verify` de `src/verify.mjs`.

| Operação | Argumentos | Resultado |
| --- | --- | --- |
| physicsSphereSweep | sphere, shape, duração, bits | clear ou hit, range, exact, witness, features, checked |
| physicsResolveContacts | bodies, contacts, iterations | resolved ou review, corpos, impulsos, certificado, método e trabalho |
| physicsSceneStep | scene, duração, bits | complete ou review, cena, tempo avançado, tempo restante e eventos |

`sphere` tem position, radius positivo e velocity opcional (zero).
`shape` acrescenta type: sphere ou triangle. Um triângulo tem vertices
(três vetores não colineares) e velocity opcional; ambas as faces
são consideradas. bits é inteiro de 0 a 40. Um resultado hit
com exact=false garante a primeira entrada no intervalo fechado;
witness é o contato avaliado no extremo superior, inclusive se já
houver sobreposição ali. A direção normal B→A não é unitária.
Em esferas a point só é fornecida para tangência; no triângulo
é o ponto mais próximo. Normal nula em sobreposição coincidente
não é usada para resposta. checked conta testes de características,
não pares; uma rejeição pela caixa envolvente pode custar zero testes.

Exemplo: duas esferas de raio 1 aproximam-se com velocidades opostas:

```json
{"version":1,"op":"physicsSphereSweep","args":[{"position":["0","0","0"],"velocity":["4","0","0"],"radius":"1"},{"type":"sphere","position":["6","0","0"],"velocity":["-4","0","0"],"radius":"1"},"1",24]}
```

A primeira entrada exata é 1/2; point = (3,0,0), normal = (-2,0,0).
O cálculo de colisão entre esfera e triângulo considera também bordas
e vértices, não somente a projeção no plano.

Para a resposta física, bodies é uma lista de 1 a 64 registros
{id, velocity, inverseMass}; inverseMass=0 representa um corpo
cinemático de velocidade prescrita. contacts é uma lista de até 64
registros {id,a,b,normal,restitution}; a e b são IDs distintos
existentes; normal não nula orientada de b para a; restitution entre
0 e 1 (padrão 0). IDs com até 64 caracteres, únicos em cada lista.
iterations é inteiro de 1 a 128. O contrato pressupõe contatos
realmente existentes: use a detecção para validá-los primeiro.
A cena combina essas duas operações automaticamente.

`scene` recebe spheres (1–16), triangles (0–32), maxEvents (1–32,
padrão 16) e iterations (padrão 64). As esferas acrescentam id,
inverseMass (padrão 1) e restitution (padrão 0); triângulos acrescentam
id e restitution, e sempre têm massa inversa zero. Os IDs são
únicos em toda a cena. A restituição do par é o mínimo entre os
coeficientes dos corpos. Pares puramente cinemáticos não são
resolvidos. O resultado preserva o estado no último instante
com geometria verificada; se falhar a resposta nesse instante,
não aplica os impulsos não certificados.

O status externo verified indica execução válida da regra. O status
interno distingue um resultado certificado (clear, hit, resolved,
complete) de review. review não autoriza continuar a simulação
como se a resposta tivesse sido encontrada.

## Modelo matemático

No referencial do objeto B, o centro da esfera percorre
p(t)=p0+(vA−vB)t. Para esferas, a condição de entrada é
distância² ≤ (rA+rB)². Para triângulos, distância² ≤ rA².
Uma caixa envolvente expandida rejeita pares separados ao longo
do intervalo. Na fase de precisão, cada face/aresta/vértice fornece
d(t)=d0+dv·t e um intervalo de validade da projeção; compara-se
a norma quadrada com o raio quadrado. O mínimo da quadrática
convexa identifica o intervalo em que existe contato. A bisseção
usa apenas comparações racionais e conserva um limite inferior
e uma testemunha superior; o menor limite de cada tipo delimita
a primeira entrada da união das características.

Para contatos simultâneos, J é a matriz cujas linhas aplicam a
normal ao corpo A e a sua oposta ao corpo B. M⁻¹ é diagonal por
corpo, repetindo a massa inversa nas três componentes. O alvo
de velocidade normal é u*=−e·min(Jv,0). Resolve-se

    A = J M⁻¹ Jᵀ, b = u* − Jv
    λ ≥ 0, w = Aλ − b ≥ 0, λᵢwᵢ = 0
    v' = v + M⁻¹ Jᵀ λ

A nova velocidade é verificada novamente contra os alvos.
Para até oito contatos: conjuntos ativos finitos, eliminação
racional, rejeição de bases singulares. Acima: Gauss-Seidel
projetado limitado, sem aceitar mero erro aproximado. Frações
intermediárias do solucionador e estado de cena têm limites
de precisão; em particular, frações grandes podem impedir um
resultado. A ordem de IDs e o método são determinísticos.
Contatos normais não implicam atrito, torque ou conservação de
energia em todo sistema de impactos simultâneos.

A cena procura o menor tempo de impacto entre pares envolvendo
corpos dinâmicos, avança nesse tempo somente se for racional
exato, reúne todos os contatos presentes (inclusive em repouso),
aplica os impulsos e procura o próximo evento. Uma tangência
inicial com velocidade normal não negativa não volta a disparar
um evento no mesmo movimento linear: o conjunto expandido é
convexo e o movimento está em seu semiespaço de suporte externo.
Sobreposições iniciais, raízes não racionais sem instante exato,
orçamento de eventos, contatos ou precisão e resposta não
certificada produzem review, sem atravessar o contato.

## Workers e experimentos reproduzíveis

`src/queue/projectile-batch.mjs` aceita as três novas operações.
A IA orquestradora fornece envelopes e decide como lidar com
review; nenhum modelo decide o resultado matemático. Lotes
independentes de até 1024 operações, até oito workers Node,
ordem de entrada preservada, limite de 8192 passos/eventos
estimados e 128 MiB de old generation por worker (não é um
limite rígido de toda a memória do processo). Não há paralelismo
interno de uma cena, filas persistentes de física ou recuperação
automática de um impacto não racional.

Execute na raiz:

    node --test
    node examples/physics-contacts-report.mjs

Resultado registrado em Node 24.24.0: 177 testes passaram,
incluindo 14 novos testes de contatos. O relatório independente
inclui 512 colisões de esferas móveis, 512 de esferas com
triângulos móveis, 128 impactos simétricos de três esferas
e uma cena com 16 esferas e 32 triângulos, em que 16 contatos
ocorrem simultaneamente em t=1/2. Esta cena terminou com
certificado exato após uma iteração projetada, tempo medido de
0,048 s. O lote de 1024 cálculos produziu resultados idênticos
com um e quatro workers; 0,043 s serial e 0,133 s paralelo.
A inicialização dos workers supera o ganho para este lote curto.
Os tempos são observações locais, não garantias de FPS.
[Dados do relatório](contatos-fisica-report.json).

## Retomada e limites

Novos módulos: physics-sweep.mjs (geometria), physics-response.mjs
(impulsos) e physics-scene.mjs (eventos e registro do contrato).
Integração em verify.mjs, fila projectile-batch.mjs, testes em
test/physics-contacts.test.mjs e relatório em examples/.
Os dois HTMLs autônomos foram regenerados com o empacotador
do próprio projeto; a interface existente não foi modificada.
Licença e histórico preservados.

Próximo incremento: aceleração durante os passos de cena,
tratamento conservador de intervalos de impacto não racionais,
correção de interpenetração, atrito tangencial, colisões de
corpos com rotação e ampliação de cenas via índice espacial.
O modelo acelerado de projectileTrace permanece separado:
não se substituiu sua trajetória curva por uma reta. Triângulos
são superfícies em translação, não corpos rígidos com rotação.
Não se afirma que o solucionador resolve toda dinâmica de
corpos rígidos, nem que os benchmarks demonstram um teorema.

## Expansão posterior

A [dinâmica de jogos](dinamica-fisica.md) acrescenta gravidade, inércia,
rotação, atrito e grade espacial por um modelo discreto aproximado;
o contrato racional de contatos contínuos permanece disponível.
