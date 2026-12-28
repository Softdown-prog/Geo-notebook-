# Hidrologia, chunks e dispersão Mie — incremento de 28/12/2026

Softdown / Geo Notebook. Base Git: 9a1953cd4744bacb3631c95bc4884c250178777f.
Implementação original em módulos ECMAScript, BigInt para balanços exatos e
binary64 para a série óptica. Mantém o contrato v1 no navegador e Node;
nenhuma dependência nova de execução, biblioteca gráfica ou modelo de IA.
A fila Node usa workers determinísticos para operações independentes.

## Contratos

Cada uma das quatro operações recebe um único objeto no envelope
`{version:1,op:"nome",args:[objeto]}`. Os campos são estritos.

| Operação | Entrada | Resultado |
|---|---|---|
| sedimentTransport | heights,water,sediment: matrizes de mesma dimensão; flowRate: racional 0..1 | água e sedimento após 1 avanço, volumes transferidos e soma antes/depois nas etapas |
| hydraulicErosion | heights,bedrock,water,sediment; rain,evaporation,flowRate,capacity,erosionRate,depositionRate,iterations | alturas, água, sedimento, balanço integral e etapas por iteração |
| terrainChunk | seed,chunkX,chunkY,size,baseHeight,octaves,mesh | alturas globais, origem, extremos e malha opcional |
| mieScatter | wavelengthsNm,radiusNm,relativeIndex,cosTheta,numberDensity,pathLength | eficiências, seção eficaz, coeficiente de dispersão, profundidade óptica, fase angular, assimetria e indicadores numéricos |

As três primeiras retornam exact:true **para o modelo discreto**; a última
retorna approximate:true. verified significa que as regras do contrato foram
executadas; não é certificado de precisão física ou prova geral. Uma falha
nos diagnósticos numéricos de Mie é inconclusive, e entradas fora do domínio
são invalid. O certificado independente geral v1 não foi estendido.

### Hidrologia e sedimentos (src/hydrology.mjs)

Cada célula tem área unitária no modelo; altura, água e sedimento usam a mesma
escala inteira de volume por célula. As matrizes têm 1..128 linhas e colunas,
com valores em strings inteiras de até 32 dígitos (alturas/rocha podem ser
negativas; água, sedimento e chuva não). bedrock ≤ heights em cada célula.
Rain constante por célula por iteração; 0..64 iterações.
evaporation, flowRate, erosionRate e depositionRate são strings racionais
entre 0 e 1; capacity entre 0 e 16 (razão sólido/água, parâmetro empírico).

1. Adicionar rain a cada célula.
2. Superfície livre S_i=h_i+w_i. Para cada vizinho ortogonal j,
   d_ij=max(0,S_i−S_j), D_i=Σd_ij. A saída de água é
   F_i=min(w_i,floor(D_i×flowRate/4)). Se D_i>0, repartir F_i
   proporcionalmente aos d_ij, usando diferenças de quocientes cumulativos
   inteiros na ordem norte, leste, sul, oeste. A soma repartida é F_i.
3. A carga suspensa exportada é floor(s_i×F_i/w_i) quando w_i>0,
   repartida pela mesma regra usando as vazões de água como pesos.
   Os fluxos são calculados sobre um snapshot; entrada não sai no mesmo
   avanço. Ausência de vizinho implica domínio fechado, sem perda na borda.
4. Evaporar floor(w_i×evaporation).
5. Definir capacidade de carga = floor((entrada+saída de água)×capacity)
   se ainda houver água, zero em célula seca. Quando carga > capacidade,
   depositar floor(excesso×depositionRate); se seca, depositar tudo.
   Quando carga < capacidade e há água, erodir floor(déficit×erosionRate),
   limitado pelo material acima de bedrock. Atualizar altura e carga
   por quantidades opostas.

sedimentTransport executa apenas os passos 2–3, sem chuva, mudança da altura,
evaporação ou troca de carga com o solo. Sedimento de uma célula seca
permanece parado nesse operador isolado.

Exemplo mínimo (envie a verify):
```json
{"version":1,"op":"hydraulicErosion","args":[{"heights":[["10","0"]],"bedrock":[["0","0"]],"water":[["8","0"]],"sediment":[["4","0"]],"rain":"0","evaporation":"0","flowRate":"1","capacity":"1","erosionRate":"1","depositionRate":"1","iterations":1}]}
```
Resulta em alturas [8,0], água [4,4], sedimentos [4,2]. Balanço:
Σ(altura+sedimento)=14 antes e depois. Subtrair a soma constante de bedrock
dá o balanço equivalente de material erodível acima da rocha.
A cada iteração confere-se Σágua=água inicial+chuva−evaporação e
Σ(altura+sedimento)=sólidos iniciais, além do piso de rocha e não negatividade.
A alocação por quocientes introduz viés discreto de direção, documentado;
não elimina toda dependência de escala ou resolução. Não há Navier–Stokes,
momento, porosidade, pressão física, infiltração, turbulência, rios de saída
aberta ou calibração geológica. A lei de capacidade é um modelo artístico.

### Terrenos procedurais por chunks (src/procedural-terrain.mjs)

seed uint32; chunkX/Y inteiros entre −1.000.000 e 1.000.000; size de 1..64
células por eixo; baseHeight inteiro de até 24 dígitos; octaves 1..8
objetos {period:1..1024,amplitude:"inteiro não negativo de até 24 dígitos"};
mesh booleano. A origem global é [chunkX×size,chunkY×size]. Uma tile de
size² células possui (size+1)² amostras, incluindo bordas.

Cada oitava usa um misturador de coordenadas uint32 com seed e índice da
oitava; não há sequência RNG dependente da ordem de geração.
A altura de cada nó de lattice está em [−amplitude,+amplitude].
A célula do lattice usa divisão floor (inclusive para coordenadas negativas).
Interpolação bilinear com pesos cúbicos smoothstep t²(3−2t), calculados
como frações inteiras; arredondamento floor por oitava e soma com baseHeight.
O gerador é uma síntese original de ruído de valores, não código de algoritmos
externos. O hash não é criptográfico; não se afirma qualidade estatística
universal. Vizinhos com mesmos parâmetros amostram idênticas coordenadas;
a escala inteira quantiza a superfície. Não há garantia de normais suaves
em LODs distintos, nem stitching adaptativo entre resoluções.

O mesh opcional inclui vertices XYZ em strings e triangles (índices zero-based,
dois por célula, winding CCW em XY). É uma superfície aberta; não deve ser
enviada a meshVolume como volume fechado. Para conectar a terrainAt,
terrainChunks ou terrainRoute, passar {vertices:mesh.vertices,
faces:mesh.triangles,origin:origin.map(String),chunkSize:[String(size),String(size)]}.
O teste de integração consulta altura racional de um vértice pela regra antiga.

**Erosão entre tiles:** geração independente é contínua, mas erodir cada tile
com fronteira fechada poderia criar desníveis. No experimento, quatro chunks
de 63 células por lado foram costurados numa matriz única 127×127 sem duplicar
as amostras de borda; a erosão processou todo o domínio por 24 iterações,
e só depois foram extraídas quatro tiles, com quatro costuras iguais.
Isso é uma demonstração de domínio unido pequeno, não solver distribuído
de águas entre chunks. Próximo passo: troca de fluxos/halos com barreira por
iteração e conservação global sem replicar células.

### Série de Mie (src/mie-scattering.mjs)

Referências matemáticas consultadas, sem consultar código de terceiros:
[NIST DLMF §10.51, recorrências e derivadas de Bessel esféricas](https://dlmf.nist.gov/10.51);
[relatório acadêmico de Ben Reed, Oxford EODG, §3.3, funções angulares e eficiências](https://eodg.atm.ox.ac.uk/eodg/1st_year_reports/ben_reed.pdf).
Fundamentos clássicos de Mie, Bessel, polinômios de Legendre, conservação
por fluxos opostos e interpolação polinomial; autoria da implementação
Softdown, não reivindicação de autoria das leis ou fórmulas públicas.

Esferas homogêneas não magnéticas e não absorventes, índice relativo real
1,01..2,5, ondas de 200..2000 nm (1..32 canais), raio 1..10000 nm.
Para cada canal exige x=2πr/λ entre 0,05 e 20. cosTheta é lista de 1..64
cossenos em [−1,1], de trás para frente; numberDensity partículas/m³
até 10^18, pathLength metros até 10^6. Use comprimentos de onda no meio,
não misture unidades de vácuo e meio. Valores numéricos finitos ou strings
racionais são convertidos para binary64.

ψ_n(z)=z j_n(z), χ_n(z)=−z y_n(z), ξ_n=ψ_n+iχ_n.
A implementação usa recorrência descendente para ψ com normalização por
ψ_0 ou ψ_1 (a de maior módulo); χ por recorrência ascendente. Derivadas
u'_n=u_(n−1)−nu_n/z. Coeficientes:
a_n=(mψ_n(mx)ψ'_n(x)−ψ_n(x)ψ'_n(mx))/(mψ_n(mx)ξ'_n(x)−ξ_n(x)ψ'_n(mx));
b_n=(ψ_n(mx)ψ'_n(x)−mψ_n(x)ψ'_n(mx))/(ψ_n(mx)ξ'_n(x)−mξ_n(x)ψ'_n(mx)).
Somar até ceil(x+4 cbrt(x)+2)+8; check dos quatro últimos termos relativos
≤ 10^-8, igualdade relativa Qext e Qsca ≤ 10^-10 (conservação esperada em
esfera não absorvente; o check não é independente da forma dos coeficientes).
O indicador de cauda é heurístico, não limite certificado do resto.

Qsca=2/x² Σ(2n+1)(|a_n|²+|b_n|²); Qext=2/x² Σ(2n+1)Re(a_n+b_n).
S1 e S2 vêm das recorrências angulares de Legendre.
Fase não polarizada normalizada por esterradiano =
(|S1|²+|S2|²)/(2πx²Qsca). O momento angular fornece g (assimetria);
seção eficaz = πr²Qsca em m²; beta=numberDensity×seção eficaz em m^-1;
profundidade óptica=beta×pathLength. A saída pode alimentar um renderer
de neblina/nuvens por comprimento de onda. Não há distribuição de raios,
absorção complexa, partículas não esféricas, polarização de saída, efeitos
de concentração, espectro RGB calibrado ou espalhamento múltiplo.
Densidade e fase são aproximações para partículas independentes, não
validação do regime de um meio denso. O integrador crepuscular anterior
permanece isotrópico/Rayleigh; não foi ligado automaticamente a Mie.

## Fila determinística

```js
import {terrainEffectsBatch} from './src/queue/terrain-effects-batch.mjs'
const reports = await terrainEffectsBatch(requests, {workers:4})
```

1..128 pedidos das quatro operações; 1..8 workers. Snapshot clonado,
partições contíguas, ordem dos envelopes integralmente preservada,
diagnósticos por operação. Admissão por JSON até 16 MiB, até 8.388.608
unidades heurísticas de trabalho e 524.288 de saída (carga por células,
iterações, malha, número de ângulos; ver função charge). Cada worker
efêmero tem limite V8 old-generation 128 MiB; não é limite de RSS total.
Falha de thread rejeita o lote. Não há cache persistente, escalonamento
automático, checkpoints nem Web Workers neste lote.

## Evidências e desempenho

`node --test test/terrain-hydrology.test.mjs`
`node experiments/terrain-hydrology-report.mjs`
`python3 experiments/check-mie-reference.py` (opcional, ambiente de teste
com SciPy e NumPy pré-instalados; não são dependências do produto)
`node --test`

[Relatório de campanhas](terrain-hydrology-report.json) com hashes SHA-256
dos envelopes, medianas de 3 repetições, Linux x64 AMD EPYC 9V45, Node v24.24.0,
9 CPUs disponíveis. Tempo inclui criação de threads e serialização.
Cada estratégia verificou os mesmos resultados completos.

| Campanha | 1 worker (ms) | 2 workers (ms) | 4 workers (ms) |
|---|---:|---:|---:|
| 16 chunks, 131.072 triângulos | 115,230 | 203,502 | 150,825 |
| 8 regiões, 32.768 células, 32 passos | 439,629 | 463,752 | 429,617 |
| 96 operações Mie, 6.144 ângulos | 2,685 | 56,385 | 78,141 |

- Chunks: 67.600 vértices incluindo duplicatas de borda, 24 costuras,
  1.560 pares de amostras correspondentes (cantos podem repetir), todas iguais.
- Hidrologia: 1.048.576 avanços de célula; 33.763.839 unidades de sólidos
  antes/depois. 208.922 unidades removidas, 47.252 depositadas, 161.670
  ainda suspensas; transporte acumulado de sedimento 12.367. Água:
  12.582.912 de chuva, 9.769.007 evaporadas, 2.813.905 restantes.
- Região costurada: 16.129 células, 24 passos, 212,594 ms; quatro costuras
  iguais após erosão e 17.497.221 de sólidos antes/depois.
- Mie: 96 operações, 6.144 amostras angulares; [comparação independente](mie-independent-report.json)
  com 72 casos e 432 ângulos, SciPy 1.17.0, NumPy 2.3.5 (somente teste).
  A referência usa funções esféricas independentes, coeficientes complexos
  diretos, derivadas de Legendre e quadratura Gauss–Legendre de 100 nós.
  Erro relativo máximo Qsca 9,91×10^-14, Qext 9,86×10^-14;
  erro absoluto de g 2,10×10^-13, fase 2,92×10^-13.
  Não são garantias para todos os valores possíveis.
- Quatro workers foram ~1,02× mais rápidos na campanha hidráulica,
  porém serial ganhou nos chunks e Mie. Threads efêmeras não compensam
  lotes pequenos e cópias de malhas; não se promete aceleração geral.

Suíte final: 360/360 testes aprovados em Node 24.24.0. Treze testes novos: balanços, limites, geração negativa, integração com
terrainAt, normalização da fase, aproximação de Rayleigh em tamanho pequeno,
paridade de execução e orçamentos. Os HTMLs existentes foram reconstruídos;
a primeira passagem da suíte detectou uma importação com alias não suportada
pelo bundler local. A importação foi corrigida, sem alterar a matemática.

Próximos passos: domínio hidráulico dividido com halos e barreira
determinística, continuidade de normais e LOD, checkpoints e pool residente,
integração espectral Mie com o integrador volumétrico; perfis de GPU e mobile
só após implementação e teste de renderização. Nenhuma alteração em outros
repositórios ou serviços.
