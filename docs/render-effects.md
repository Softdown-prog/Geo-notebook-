# Geometria de terreno e efeitos de luz — referência matemática v1

Softdown / Geo Notebook — 28/12/2026.
Base Git: b75dd29f0cda0c8dca20a301e12102e5cfc7c21f.
Implementação original sem código ou bibliotecas de renderização externos.
Fundamentos clássicos: conservação por fluxos opostos (diferenças finitas),
intersecção linear e recorte por semiplanos, mistura convexa e alfa
pré-multiplicado, lei de Rayleigh, projeção escalar, lei do cosseno de Lambert,
ângulo sólido e lei de Beer–Lambert. São modelos matemáticos de referência,
não novas leis físicas nem prova formal geral.

## Operações do contrato JSON v1

Cada operação recebe um único objeto em args. Os exemplos abaixo omitem
o envelope comum: `{version:1,op:"nome",args:[objeto]}`.
Números exatos são strings inteiras ou frações (sem ponto flutuante).
Para os dois integradores numéricos, valores finitos ou strings racionais
aceitas por dynamics-math são convertidos a binary64.
O resultado inclui exact:true **ou** approximate:true; verified indica
execução válida dentro das regras, não uma garantia sobre o mundo físico.

| Nome | Entrada e limites | Resultado |
|---|---|---|
| terrainErosion | heights: matriz até 64×64 de inteiros de até 32 dígitos; talus: inteiro não negativo; rate: racional 0..1; iterations: 0..64 | mapa, soma antes/depois, transferências e iterações |
| mapClipTriangle | triangle: três vetores XYZ; bounds: {min:[x,y],max:[x,y]}, retângulo estrito | polígono recortado, índices de triângulos, área XY exata, orientação; contato sem área separado |
| textureBlend | width,height; layers: de 1 a 8 arrays de RGBA linear; weights: array de pesos por camada e texel; até 4096 texels | RGBA racional linear com alfa reto; soma dos pesos exatamente 1 por texel |
| rayleighScatter | wavelengthsNm: 1..32 comprimentos entre 200 e 2000 nm; referenceNm, referenceBeta ≥ 0, cosTheta entre -1 e 1, pathLength ≥ 0 | coeficientes relativos, profundidades ópticas, fase simbólica phasePerPi |
| vaporCone | apex,baseCenter,point: XYZ; radius positivo; peakDensity ≥ 0 | dentro/fora, fração axial, densidade racional |
| imageBasedLighting | width ≤ 256, height ≤ 128, até 16384 pixels RGB lineares em ordem lat-long; normal não nula; albedo RGB entre 0 e 1 | irradiância RGB, radiância difusa, soma de ângulos sólidos |
| crepuscularRay | segments: 1..256 em ordem câmera → fundo, cada {length,density,extinction,scattering,visibility,light:[R,G,B]}; background RGB, phase: isotropic ou rayleigh, cosTheta | radiância, contribuição espalhada, transmitância e profundidade óptica |

Para as operações numéricas, RGB incidente e grandezas não negativas dos
segmentos têm teto 10^6; scattering ≤ extinction, visibility entre 0 e 1.
Todos os comprimentos e coeficientes devem usar unidades coerentes entre si.
Não há conversão automática de cor sRGB, unidades ou decodificação de imagens.

## Modelos implementados

- **Erosão térmica:** para cada par de vizinhos ortogonais, uma transferência
  inteira floor(max(0,|hi−hj|−talus) × rate/4) desce da célula mais alta
  à mais baixa. Todos os fluxos vêm do snapshot da iteração; o domínio é
  fechado. A soma das alturas é conservada e os extremos globais não se
  expandem. A quantização pode parar antes de atingir o talus. Não modela
  água, transporte hidráulico, vento, combustão ou sedimento real.
- **Recorte de mapa:** quatro semiplanos XY fechados. Interseções usam
  t=(limite−a[axis])/(b[axis]−a[axis]); interpolação XYZ a+t(b−a).
  Triangulação em leque conserva a orientação projetada. Vértices sobre
  limites coincidem exatamente entre tiles vizinhos; não há UVs, atributos,
  recorte de malhas verticais ou cap de volumes neste incremento.
- **Mistura de texturas:** A=Σ(w×a); RGB=Σ(w×a×rgb)/A quando A>0,
  RGB zero se A=0. Evita contaminação pela cor de texels transparentes.
  Sem resampling, normal maps, PBR, anisotropia ou composição de ordem de
  camadas (é mistura ponderada, não operador over).
- **Rayleigh:** beta(lambda)=betaRef×(lambdaRef/lambda)^4;
  tau=beta×distância; P=3(1+cos²theta)/(16π), representado pelo coeficiente
  de 1/π. Modelo relativo para partículas suficientemente pequenas frente
  à onda: não calcula atmosfera estratificada ou regime Mie.
- **Cone de vapor:** eixo v=base−apex, t=dot(p−apex,v)/dot(v,v).
  Dentro se 0≤t≤1 e distância radial²≤(raio×t)²; densidade ilustrativa
  peak×(1−t)×(1−radial²/(raio×t)²), com ápice definido separadamente.
  Não resolve fluido, termodinâmica nem espalhamento múltiplo.
- **Luz por imagem (IBL difusa):** integração por centros de texels do
  mapa equiretangular, eixo polar +Y, phi=0 em +X. Peso do texel =
  max(0,n·l)×Δphi×(cos(theta0)−cos(theta1)). Irradiância soma L×peso,
  radiância difusa=albedo×irradiância/π. Aproximação espacial e binary64;
  não há BRDF especular, mapa HDR decodificado, sombras nem GPU.
- **Raios crepusculares:** para cada segmento homogêneo,
  dτ=densidade×extinção×comprimento, T_out=T_in×exp(−dτ).
  Contribuição=T_in×(1−exp(−dτ))×(scattering/extinction)×visibilidade×fase×luz,
  zero se extinction=0. expm1 evita cancelamento para profundidades pequenas.
  Resultado soma contribuições + T_final×fundo. Visibilidade e luz incidente
  são fornecidas pelo chamador (não há rastreamento de sombra ou transmissão
  da fonte até a amostra calculada internamente).

## Ensaios

`node --test test/render-effects.test.mjs` e
`node experiments/render-effects-report.mjs`.
[Relatório JSON](render-effects-report.json), com sete operações, entradas
sintéticas reproduzíveis e igualdade de replay no mesmo runtime.
O teste de 4096 células e 16 passos conserva a soma exatamente; recorte em
dois tiles divide área 2 em 3/2 e 1/2, com a mesma costura XYZ.
450 nm possui coeficiente 28561/6561 vezes o de 650 nm no modelo relativo.
A integral do mapa de luz uniforme aproxima a solução analítica; o teste
volumétrico distingue cone iluminado de totalmente ocluído com igual
transmitância. Nove testes incluem bordas, casos inválidos e subdivisão de
segmentos. Sem medição de render, FPS ou GPU. Operações racionais não
estendem o certificado geral v1; integrações numéricas não são certificadas
por intervalos.

Próximo passo: erosão hidráulica separada com balanço, recorte por chunks
com atributos, receitas/layers por máscaras de terreno, validação independente
e integração do gerador de texturas e iluminação com pipeline de render.

## Continuação

A expansão seguinte de [hidrologia, chunks e Mie](terrain-hydrology.md)
implementa erosão hidráulica, transporte de sedimentos, geração procedural
e série de Mie aproximada, em módulos separados.
