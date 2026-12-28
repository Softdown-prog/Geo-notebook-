# Busca em lote, cancelamento de momentos e limites algébricos

Projeto Geo Notebook · Rodrigo Lopes (Softdown / Softload).
27/12/2026 (Brasília). Base: 042a812b55ecdd17f0c0f5802a4f79367f95d13a.

## Decisão antes de implementar

Preservar o comparador JSON original e a enumeração de referência. Criar
experimentos independentes em JavaScript ESM e BigInt, sem dependências.
Trabalhar em três direções complementares:

1. Reutilizar intervalos diádicos de cada raiz para ordenar muitos
   multiconjuntos simultaneamente. Eliminar identidades algébricas e
   candidatos ao mínimo cuja faixa inteira seja separada do melhor limite.
   Usar o verificador original para certificar comparações restantes.
2. Buscar padrões inteiros de cancelamento de momentos (somas de potências)
   e deduzir limites de Taylor para famílias de somas de raízes próximas.
3. Investigar limites inferiores por classes quadradas dependentes,
   posto binário de seus fatores primos e norma algébrica. Medir a
   contribuição desses refinamentos em instâncias concretas.

Os experimentos são finitos e devem falhar explicitamente se a precisão
for insuficiente. Nenhuma alegação de solução universal ou novidade de
teorema será baseada apenas em dados experimentais.

## 1. Busca exaustiva em lote com intervalos reutilizados

Implementação: [radical-separation-batch.mjs](../../experiments/radical-separation-batch.mjs).
O domínio experimental passou de 2.000 para 400.000 multiconjuntos,
n entre 2 e 512, k entre 1 e 8. O comparador público não foi alterado.

### Por que a busca certifica um mínimo

Cada inteiro a positivo admite decomposição única a=t²*d, com d livre de
quadrados. Para a até 512, basta testar divisores quadrados e escolher o maior.
Uma soma é representada pelo mapa d -> soma dos respectivos t. Identidades
de mapas significam valores iguais. A independência racional de raízes
de partes livres de quadrados distintas garante a recíproca. Mantemos um
representante por mapa. Mesmo sem usar a recíproca como critério de
descarte, a exigência de intervalos disjuntos impediria declarar um mínimo
se existissem duas formas diferentes com o mesmo valor.

Em cada rodada, calculamos [l_a,h_a]/2^B para cada raiz sqrt(a), usando
quadrados inteiros, com h_a=l_a ou l_a+1. Cada soma reutiliza esses
intervalos. A lista de somas é ordenada por limite inferior e sua ordem
fica certificada se o limite superior de cada soma é estritamente menor
que o limite inferior da próxima. Se houver sobreposição, dobra-se B
(início em min(32,maxBits), última rodada limitada a maxBits).
Sem ordem certificada, encerra-se com erro e nenhum mínimo.

Para cada par consecutivo A<B, a distância B-A tem intervalo
[l_B-h_A,h_B-l_A]/2^B. Seja U o menor dos limites superiores de todas
as distâncias entre vizinhos. Uma distância cujo limite inferior
exceda U não pode ser mínima. Os candidatos restantes são comparados
pelo verificador original. Como toda diferença não consecutiva é soma
de diferenças positivas consecutivas, nenhuma é menor que o mínimo
consecutivo. O programa devolve sua testemunha e revalida o sinal pelo
verificador original. Finalmente estreita o intervalo da testemunha
com as raízes individuais no orçamento solicitado, registrando também
cada desigualdade inteira. Os dados registram as duas formas de certificado.

Esta estratégia reutiliza cálculos em um conjunto finito e reduz a
necessidade de calcular sinais individualmente. A enumeração ainda tem
binom(n+k-1,k) entradas; não é uma solução polinomial no tamanho em bits
para entradas arbitrárias. Os resultados também não demonstram a complexidade
de uma comparação arbitrária.

### Resultados reproduzidos

Node 24.24.0. Orçamento de 128 bits em todos os casos.
Valores decimais abaixo arredondados apenas para apresentação; intervalos
inteiros e testemunhas completas constam nos [dados experimentais](dados/radicais-etapa2.json).

| n | k | Multiconjuntos | Somas distintas | B da última rodada de ordenação | Comparações restantes de gaps | Diferença mínima aproximada |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 21 | 3 | 1.771 | 1.672 | 32 | 0 | 3,9971349984e-7 |
| 512 | 2 | 131.328 | 130.764 | 32 | 0 | 1,4446699883e-9 |
| 100 | 3 | 171.700 | 164.645 | 32 | 1 | 8,4487216459e-10 |
| 50 | 4 | 292.825 | 257.573 | 64 | 0 | 1,8517962412e-10 |
| 32 | 5 | 376.992 | 302.659 | 64 | 0 | 3,8649714704e-10 |
| 22 | 6 | 296.010 | 227.868 | 32 | 79 | 1,5517054737e-9 |
| 17 | 7 | 245.157 | 173.420 | 32 | 458 | 1,5517054737e-9 |
| 15 | 8 | 319.770 | 241.670 | 32 | 3 | 6,0720113332e-9 |

Total: 1.835.553 multiconjuntos em oito instâncias, incluindo a
revalidação de n=21,k=3. As duas instâncias k=6 e k=7 acima admitem
a mesma diferença mínima, pois a testemunha de k=7 acrescenta um
radicando 1 a ambos os lados da testemunha de k=6. Em geral, r(n,k+1)
<= r(n,k) por adição do mesmo termo; não presumir igualdade para todo k.
Aumentar n também não pode aumentar r(n,k), pois amplia o domínio.

Para n=50,k=4, testemunha:
sqrt(16)+sqrt(34)+sqrt(41)+sqrt(46) -
sqrt(24)-sqrt(30)-sqrt(37)-sqrt(43).
O certificado direto do núcleo anterior já fornece
[3415961131,3415961138]/2^64; refinamento a 128 bits no JSON.

Comparação de desempenho n=21,k=3 na mesma sessão: cinco execuções de
cada método, mediana do anterior 134,107 ms (17.959 chamadas ao verificador
durante a busca), mediana do novo 2,511 ms (1.671 verificações de ordem
por intervalos, 0 comparações de gaps e 1 validação da testemunha).
Cerca de 53 vezes mais rápido neste ensaio, não garantia de desempenho
em outros computadores. O tempo inclui a preparação, ordenação e
certificação. Os números de operações são de tipos diferentes.
A maior memória RSS registrada ao final de um caso na sessão cumulativa
foi aproximadamente 469 MiB; não representa pico de memória isolado.
Nenhum teste de navegador ou benchmark na VPS do titular foi feito.

## 2. Padrões de cancelamento de momentos

Implementação: [radical-separation-moments.mjs](../../experiments/radical-separation-moments.mjs).
A busca usa multiconjuntos de k deslocamentos inteiros num intervalo pequeno.
Agrupa pela assinatura das somas de potências até ordem p-1 e busca dois
valores diferentes da soma de potências de ordem p. É uma abordagem
baseada em identidades clássicas de somas de potências.
Os padrões abaixo foram encontrados por esta enumeração independente.
Não se afirma que sejam novas soluções desse problema clássico.

Sejam A,B multiconjuntos de k deslocamentos não negativos e N>0. Definimos

    D(N) = sum_{a in A} sqrt(N+a) - sum_{b in B} sqrt(N+b)
    M_j = sum_{a in A} a^j - sum_{b in B} b^j.

A igualdade de cardinalidade implica M_0=0. Seja p a primeira ordem
positiva em que M_p é não nulo. Para multiconjuntos distintos de tamanho k
existe p<=k pelas identidades de Newton, que recuperam os coeficientes
do polinômio mônico com essas raízes a partir dos primeiros k momentos.
A expansão de Taylor de sqrt(x) ao redor de N fornece

    D(N)/sqrt(N) = C_p*M_p/N^p + R,
    |R| <= |C_(p+1)|*(sum a^(p+1)+sum b^(p+1))/N^(p+1),

onde C_j = binomial(1/2,j). A desigualdade do resto segue da forma de
Lagrange e de a magnitude da derivada de ordem p+1 de sqrt(x) ser
decrescente para x>=N. Todos os deslocamentos são não negativos.
O código calcula os coeficientes e o limite do resto como frações exatas.
Como sqrt(N)>0, quando a faixa racional está estritamente de um lado de
zero, o sinal de D(N) fica provado. Caso contrário, o método Taylor
fica inconclusivo; o comparador direto roda separadamente.

O quociente entre limite do resto e magnitude da parcela principal é

    rho = ((2p-1)*(sum a^(p+1)+sum b^(p+1))) /
          (2*(p+1)*|M_p|*N).

Quando rho<1, a parcela dominante determina o sinal e fornece limites
superior e inferior de magnitude. Para deslocamentos fixos com M_p!=0,
isso demonstra |D(N)| assintoticamente proporcional a N^(1/2-p).
Como os radicandos ficam até N+max(A,B), as famílias também fornecem
limites superiores construtivos para r(N+max(A,B),k) quando N é grande.

### Famílias encontradas

| k = p | A | B | C_p*M_p | Examinados até encontrar | Ordem de grandeza quando N cresce |
| ---: | --- | --- | ---: | ---: | --- |
| 2 | 1,1 | 0,2 | 1/4 | 8 | N^-1,5 |
| 3 | 1,1,4 | 0,3,3 | 3/4 | 70 | N^-2,5 |
| 4 | 1,1,6,6 | 0,3,4,7 | 45/8 | 1.040 | N^-3,5 |
| 5 | 1,2,10,14,18 | 0,4,8,16,17 | 11025/16 | 28.523 | N^-4,5 |
| 6 | 1,1,8,8,15,15 | 0,3,5,11,13,16 | 14175/8 | 38.690 | N^-5,5 |

Com N=1.000.000, as cinco famílias tiveram sinal positivo comprovado
tanto por Taylor quanto pelo comparador diretamente (até 128 bits).
Com N=10^60 e k=p=6, Taylor demonstra sinal positivo e delimita
uma diferença aproximadamente 1,771875e-327, com erro relativo certificado
pelo rho exato no JSON. O comparador anterior permanece inconclusivo
com orçamento de 128 bits; confirma positivo quando autorizado até
2.048 bits. Esta é uma classe de instâncias resolvida com outra forma
de certificado, com manipulação racional de poucos momentos.
A abordagem requer janela adequada e dominância da primeira parcela.
Não estabelece limite inferior global para todos os radicandos.

## 3. Limites inferiores sensíveis à estrutura algébrica

Implementação: [radical-separation-rank.mjs](../../experiments/radical-separation-rank.mjs),
válida para inteiros positivos até 512 e até oito termos por soma.

Para alfa diferente de zero, agrupar em alfa=sum c_i sqrt(d_i),
onde os d_i são distintos e livres de quadrados (d_i=1 permitido), e c_i
inteiros não nulos. Escrever cada d_i como vetor de incidência mod 2
dos primos que o dividem. Seja r o posto desses vetores sobre F2.
O corpo K gerado pelas raízes tem grau D=2^r, por independência de
classes quadradas e a estrutura clássica de extensões multiquadráticas.
As imagens de alfa correspondem às 2^r combinações de sinais dadas
pelos caracteres desse espaço. Em particular, dependências entre as
classes impedem atribuir sinais arbitrários a todas as raízes.

### Demonstração do limite refinado

Defina S=sum c_i²*d_i. Pela ortogonalidade de caracteres distintos
sobre o grupo finito de automorfismos G, ao elevar os conjugados
de alfa ao quadrado e calcular a média, os termos cruzados desaparecem:

    (1/D) * sum_{sigma in G} sigma(alfa)^2 = S.

Como alfa é inteiro algébrico não nulo, sua norma é um inteiro não
nulo. Portanto o produto dos módulos de seus conjugados é pelo menos 1.
Isolar o fator |alfa| e aplicar média aritmética-geométrica aos
quadrados dos D-1 fatores restantes dá

    |alfa|² >= ((D-1)/(D*S))^(D-1)     (D>1).

Se D=1, alfa é inteiro e |alfa|²>=1.

Há ainda simetria de sinal quando existe um funcional linear no espaço
de classes quadradas que vale 1 sobre todas as classes ativas.
Testamos isso por eliminação de Gauss binária com coluna aumentada de 1.
Se existe, há involução s de G tal que s(alfa)=-alfa. Para D>=4, escolher
um subgrupo H complementar a {1,s}; M=|H|=D/2 é par. O produto
P=prod_{h in H} h(alfa) é um inteiro algébrico. É fixo por H, e por s
porque s troca o sinal dos M fatores e M é par. Logo P é racional e
inteiro não nulo. A média dos quadrados sobre H continua igual a S,
pois os pares h e sh têm quadrados iguais. Aplicando o mesmo argumento
aos M fatores:

    |alfa|² >= ((M-1)/(M*S))^(M-1)     (M=D/2, M>1).

Quando D=2 e existe simetria, a forma reduzida é um único c sqrt(d),
de modo que |alfa|²=c²*d>=1. Isso cobre M=1. Se não há simetria,
M=D e vale o primeiro limite. Esta demonstração usa norma,
ortogonalidade de caracteres e AM-GM clássicas. A literatura também
estuda produtos de metade dos conjugados e estimativas de momentos;
não estamos reivindicando prioridade desse tipo de limite.

O programa retorna a desigualdade racional exata para o quadrado se
M<=64. Para qualquer M no domínio experimental, devolve um expoente
inteiro E que garante |alfa|>=2^-E, obtido arredondando para cima o
logaritmo binário do inverso da razão (sem ponto flutuante). Com m
componentes na forma reduzida, um orçamento

    B = E + ceil(log2(m)) + 1

garante que a largura m/2^B do intervalo do comparador é estritamente
menor que o módulo de alfa. Essa largura força uma decisão de sinal.

Comparação com a estimativa elementar conservadora da etapa 1
(utilizando radicandos distintos antes de agrupar e a cota 2k*n),
e não com o melhor limite conhecido na literatura:

| Instância testemunha | Posto r | B anterior | B refinado suficiente |
| --- | ---: | ---: | ---: |
| n=21,k=3 | 3 | 221 | 32 |
| n=512,k=2 | 3 | 168 | 42 |
| n=100,k=3 | 5 | 314 | 72 |
| n=50,k=4 | 7 | 2.299 | 576 |
| n=32,k=5 | 6 | 1.147 | 288 |
| n=22,k=6 | 5 | 508 | 128 |
| n=15,k=8 | 5 | 16.381 | 145 |

O limite de precisão é suficiente, não necessariamente mínimo.
A dependência de 2^r pode ser tratável quando o posto é pequeno,
mas continua exponencial quando r cresce. O algoritmo de classificação
por primos é propositalmente limitado a inteiros pequenos e não
demonstra fatoração polinomial em log n. Para uma classe com posto
prometido fixo, a estimativa implica precisão polinomial em k e log n
mesmo usando o comparador original sem fatoração. Essa é uma
consequência restrita e clássica; o resultado é limitado à estrutura descrita.

## 4. Referências e proveniência

- [Nguyen — identidades de somas de potências](https://users.rowan.edu/~nguyen/papers/new-proof-prouhet-tarry-escott.pdf).
- [Aymone et al. — Quantitative linear independence for square roots (2026, preprint)](https://arxiv.org/abs/2609.14161).
- [Narrow-window separation and norm-method bounds for SSR (2026, preprint)](https://hexagonmath.org/pdf/2611.01275v2).
- Ferramentas matemáticas clássicas usadas: identidades de Newton, Taylor
  com resto de Lagrange, norma de inteiro algébrico, ortogonalidade
  de caracteres sobre espaços F2 e desigualdade AM-GM.

Os artigos relacionados foram identificados por pesquisa de enunciados e
resumos durante a etapa. Não reproduzimos seus códigos ou datasets.
A estratégia de experimento, implementação e dados são produzidos no
Geo Notebook; não foi estabelecida novidade de uma descoberta científica.
Os limites da família simples de momentos são válidos apenas no domínio demonstrado.

## 5. Validação e retomada

- `node --test`: 66 testes aprovados, 0 falhas, incluindo os 57 antigos.
- `node experiments/radical-separation-batch.mjs 50 4 128`: teste de escala.
- `node experiments/radical-separation-moments.mjs 6 18 1000000 256`: família de ordem 6.
- `node experiments/radical-separation-rank.mjs 6,21,21 14,15,16`: limite por posto.
- `node experiments/radical-separation-report.mjs`: gera o JSON da pesquisa.
  Tempos e memória dependem do ambiente; o restante pode ser reproduzido.
- A suíte compara mínimos do novo método com o anterior em oito
  domínios pequenos, verifica os certificados de raiz do refinamento,
  testa ordenação inconclusiva, entradas inválidas e casos maiores.
  Compara o certificado de Taylor com escalas verificadas pelo núcleo e
  testa posto e simetria contra enumeração independente de sinais.
- Arquivos novos: experiments/radical-separation-batch.mjs,
  experiments/radical-separation-moments.mjs, experiments/radical-separation-rank.mjs,
  experiments/radical-separation-report.mjs, test/radical-separation-research.test.mjs,
  docs/matematica/radicais-etapa2.md e docs/matematica/dados/radicais-etapa2.json.
  README e documento da etapa 1 receberam ligações. Núcleo público,
  contrato, AGENTS.md, licença e histórico foram preservados.

Próximo passo: preparar um comparador que selecione o certificado de
Taylor automaticamente em janelas estreitas, ou o limite por posto
quando as classes forem conhecidas, com retorno intervalar para os
demais casos. Ampliar a busca de padrões de momentos com poda por
assinaturas e testar uma hipótese de separação para classes de posto
restrito. O obstáculo teórico é obter um limite uniforme com
crescimento polinomial em k e log n, inclusive quando o posto aumenta.
