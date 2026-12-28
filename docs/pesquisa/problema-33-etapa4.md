# TOPP 33 — etapa 4: base decimal simbólica e sinal por primeiro momento

Geo Notebook / Rodrigo Lopes (Softdown / Softload), 28/12/2026.
Base Git: b0e8e7ad4784326b35034902777e2e1a6e05b025.
Implementação original incremental, baseada nas mesmas identidades clássicas
de Taylor e coeficientes binomiais da [etapa 3](problema-33-etapa3.md).
Sem dependências externas, serviços pagos ou alteração das licenças.

## Objetivo e decisão

Investigar comparações com radicandos de 400, 1.000, 10.000 e 1.000.000 de
dígitos, sem construir as raízes, a base gigantesca ou denominadores de
Taylor proporcionais ao expoente. É uma **classe estruturada** de entradas,
não um comparador geral de quaisquer números gigantes ou uma solução
universal do problema TOPP 33.

O método anterior recebe radicandos inteiros explícitos até 128 dígitos;
permanece inalterado. Esta etapa introduz **novo contrato** no verificador v1:
`compareSymbolicRadicalSums`. Cada termo tem forma
count × sqrt(10^baseExponent + offset), com a mesma base em ambos os lados.
O expoente é um inteiro pequeno no JSON, **não** um BigInt que materializa
10^baseExponent. Offsets, multiplicidades, momentos e cotas constantes
são inteiros BigInt exatos. Não há chamada de sqrt, decimal ou fatoração.

## Contrato

```json
{"version":1,"op":"compareSymbolicRadicalSums","args":[{"baseExponent":399,"left":[{"offset":"0","count":"1"},{"offset":"2","count":"1"}],"right":[{"offset":"1","count":"2"}],"maxDegree":8}]}
```

Compare sqrt(10^399) + sqrt(10^399+2) com 2 sqrt(10^399+1).
Todos os radicandos têm 400 dígitos; cada raiz tem cerca de 200 dígitos
na parte inteira. O resultado sign=-1 indica que a soma da esquerda é menor.

- baseExponent inteiro de 0 a 1.000.000; maxDegree de 0 a 64.
- left/right: até 128 termos compactos por lado; cada objeto contém
  offset inteiro canônico não negativo (string de até 128 dígitos) e
  count inteiro estritamente positivo (string de até 32 dígitos).
  Duplicatas podem ser somadas; deslocamentos idênticos em ambos os lados
  cancelam exatamente as multiplicidades comuns.
- verified: result = {sign:-1|0|1, magnitude, certificate}.
- inconclusive: result=null, diagnostic=symbolic_base_too_small ou
  symbolic_moment_budget_exhausted. Etapas registram ordem, limiar
  quando disponível e baseExpanded:false/rootsEvaluated:0.
- invalid: argumento malformado ou acima dos limites.
- magnitude = null ou {lowerPower10,upperPower10Exclusive},
  cotas de ordem decimal da **diferença absoluta**. Não é a posição
  exata do primeiro dígito impresso diferente nas duas somas.

Limites são políticas de trabalho deste contrato, não limites do BigInt.
Para nomes de operação antigos, formatos de certificados, cache de NPC e
limites de entrada antigos não mudam. O certificado geral v1 não é ampliado
automaticamente; este método produz seu próprio certificado transferível.

## Fundamento

Agrupar os termos restantes por offset x_i >= 0, com multiplicidade
assinada c_i. Seja N = 10^E, D = Σ c_i sqrt(N+x_i).
Então D/sqrt(N) = Σ c_i sqrt(1+x_i/N).
Os momentos exatos M_j = Σ c_i x_i^j cancelam os termos correspondentes
na expansão de Taylor. Se k for a primeira ordem com M_k != 0:

    k_0 = 1
    k_j = 2*(-1)^(j-1)*Catalan(j-1)  (j>=1)
    binom(1/2,j) = k_j / 4^j
    A = k_k * M_k

Os restos de Taylor de sqrt(1+t) para t>=0 têm os sinais das derivadas
seguintes, portanto o valor está entre os polinômios consecutivos de
ordem k e k+1, inclusive fora da região de convergência da série infinita.
Não presumimos validade de uma série infinita truncada.

Para cada termo, a correção inteira no numerador comum é
r_i = k_(k+1)*c_i*x_i^(k+1).
Defina L = Σ min(0,r_i), U = Σ max(0,r_i).
Obtemos o intervalo certificado

    (4*A*N + L)/(4*N)^(k+1) <= D/sqrt(N)
                            <= (4*A*N + U)/(4*N)^(k+1).

O denominador é positivo e permanece **simbólico**. O centro tem apenas
um coeficiente inteiro e uma potência decimal, que não são multiplicados
por uma expansão de N. Se A>0, basta 4*A*10^E > -L.
Se A<0, basta 4*abs(A)*10^E > U. A desigualdade é estrita:
igualdade no limiar não prova sinal.

### Comparação por comprimento e prefixo

Para a>0 e b>=0, comparar a×10^E com b usando o comprimento decimal
len(str(a))+E. Comprimentos diferentes determinam a ordem.
Se iguais, comparar str(a) com o prefixo de b do mesmo comprimento e
verificar se o sufixo de b contém algum dígito não zero.
Isso equivale à comparação inteira sem alocar E zeros.

O menor expoente e_min para a×10^E>b é encontrado comparando no candidato
max(0,len(str(b))−len(str(a))) e, se não for estrito, adicionando 1.
O resultado certifica todo E>=e_min para a mesma lista de deslocamentos
e multiplicidades. Se a desigualdade falhar, o método não tenta
ordens superiores nesta versão: devolve inconclusive, não um palpite.

As potências dos offsets são atualizadas incrementalmente. O tamanho
dos BigInts intermediários depende dos dígitos dos offsets, pesos e
grau; para um mesmo conjunto de termos não depende do tamanho de N.
Não se deduz complexidade polinomial geral do TOPP 33: offsets dispersos,
limites insuficientes ou identidades não triviais podem exigir outras
estratégias. Aumentar N também não resolve todas as famílias possíveis
de entradas que variam com N.

### Magnitude da diferença

Quando 4*abs(A)*10^E >= 2*max(abs(L),abs(U)), o erro aditivo
é no máximo metade do centro. Segue

    abs(A)/(2*4^k) * 10^(E*(1/2-k)) <= abs(D)
        <= 3*abs(A)/(2*4^k) * 10^(E*(1/2-k)).

A potência meio-inteira é tratada por piso e, em caso ímpar, usando
3 < sqrt(10) < 4. A ordem de grandeza da fração restante é determinada
por comparação de comprimentos/prefixos. Assim obtêm-se inteiros p,q
tais que 10^p <= abs(D) < 10^q, sem expandir D nem N. Se a cota de
metade não vale, a magnitude fica null mesmo que o sinal esteja certificado.

## Certificados portáveis e conferência independente

Formato `geo-notebook-symbolic-moment-certificate`, versão 1.
Inclui os args completos e sign; para cancel-identical, somente isso e o
método. Para leading-moment-power-of-ten, inclui firstNonzeroOrder,
firstNonzeroMoment, coefficientNumerator, centerCoefficient, lowerCorrection,
upperCorrection, minimumExponent e magnitude.

`experiments/check-symbolic-moment-certificate.py`, Python stdlib,
reconta termos com Counter, recompõe cada momento por potências diretas,
coeficientes por math.comb em vez da recorrência do motor e o resto por
contribuições individuais. Valida o limiar por divisão decimal de b
(truncar o sufixo) no expoente informado e no imediatamente anterior;
recalcula magnitude com comparações de frações. Nunca expande 10^E.
Formato JSON Lines (uma linha por certificado), 256 KiB por linha e
limite de campos; rejeita campos extras, mudança de sinal, intervalos,
limiar ou ordem adulterados. Verifica entradas presentes no documento,
não assinatura ou origem. Confia no teorema clássico do resto de Taylor,
não prova formal mecanizada.

A referência independente adicional `experiments/symbolic-moment-reference.mjs`
expande explicitamente N **apenas para comparação experimental** (E<=2000),
calcula raízes inteiras de radicandos escalados por potências de dois,
reúne cotas diádicas assinadas até 131072 bits. Não usa momentos nem
o certificado simbólico. A construção de diferenças finitas usa os
coeficientes binomiais clássicos. As famílias com cancelamento de ordem
k são testes controlados de escala, não descobertas de novas identidades.

## Reproduzir

```sh
node --test test/symbolic-moments.test.mjs
node experiments/symbolic-moment-report.mjs
python3 experiments/check-symbolic-moment-certificate.py < docs/pesquisa/dados/problema-33-simbolico-certificado.json
node --test
```

Os dois HTMLs autônomos foram reconstruídos para incluir o novo contrato.
A suíte completa contém 368 testes aprovados, sem falhas; oito testes
novos incluem comparação diferencial por raízes de 400/1000 dígitos,
checagem independente da magnitude, rejeição de certificado adulterado,
orçamento de grau, limiar estrito, entradas inválidas e escala de um
milhão de dígitos.

## Resultados medidos

[Relatório JSON](dados/problema-33-simbolico.json) e
[certificado de um milhão de dígitos](dados/problema-33-simbolico-certificado.json).
Node 24.24.0, Linux x64, AMD EPYC 9V45, 9 CPUs disponíveis.
Campanha de 28 grupos (4 tamanhos × ordens 1, 2, 6, 7, 16, 32 e 64),
48 expressões por grupo, três medições por grupo. Varia deslocamento,
passo e orientação da comparação. As 1.344 expressões controladas
foram certificadas. Doze casos adicionais com offsets até 122 dígitos
também passaram, incluindo ordem 64 (certificado máximo de 42.238 bytes).
A campanha dispersa, 300 casos de bases pequenas, produziu 85 sinais
certificados e 215 inconclusivos; a referência diádica resolveu todos,
sem desacordo em sinais certificados.
Todos os **1.441 certificados** dessas campanhas foram aceitos pelo
verificador Python independente (808,853 ms, incluindo I/O e subprocesso).
As comparações explícitas por raízes de 400/1000 dígitos são uma campanha
adicional de 24 casos e também concordaram.

| Dígitos do radicando | Ordem | Expressões | Tempo simbólico de 48 (ms, mediana) | Maior certificado (bytes) |
|---:|---:|---:|---:|---:|
| 400 | 6 | 48 | 1,696 | 660 |
| 1.000 | 6 | 48 | 0,342 | 660 |
| 10.000 | 6 | 48 | 0,534 | 663 |
| 1.000.000 | 6 | 48 | 0,382 | 669 |
| 400 | 64 | 48 | 22,357 | 3.979 |
| 1.000 | 64 | 48 | 15,058 | 3.979 |
| 10.000 | 64 | 48 | 15,733 | 3.982 |
| 1.000.000 | 64 | 48 | 17,132 | 3.988 |

Tempos de grupos tão pequenos têm ruído de JIT/GC e carga do ambiente;
não inferir que bases maiores sejam mais rápidas. O comprimento da base
não afeta o volume de cálculo com os offsets fixos.

| Dígitos | Ordem | Casos | Simbólico (ms) | Diádico expandido (ms) | Bits máximos usados / referência |
|---:|---:|---:|---:|---:|---:|
| 400 | 6 | 4 | 0,047 | 16,016 | 8.192 |
| 400 | 7 | 4 | 0,058 | 46,496 | 16.384 |
| 400 | 16 | 4 | 0,177 | 298,963 | 32.768 |
| 1.000 | 6 | 4 | 0,093 | 151,477 | 32.768 |
| 1.000 | 7 | 4 | 0,101 | 166,484 | 32.768 |
| 1.000 | 16 | 4 | 0,195 | 972,432 | 65.536 |

Medianas de 3 amostras por grupo de quatro comparações, incluindo
montagem do resultado (sem checker independente). A referência calcula
308..952 raízes inteiras escaladas por lote contado na última amostra;
o método simbólico nenhuma. Ganhos pertencem a estas famílias, a este
comparador diádico independente e ao ambiente; não a todos os algoritmos.
A referência expandida não foi executada para um milhão de dígitos.

Exemplo compacto e rigoroso: diferença finita de ordem 64, N=10^999999,
offsets 0..64, pesos binomiais assinados. Pedido de 2.667 bytes e
certificado de 3.597 bytes (JSON compacto) afirmam corretamente sign=-1
e o intervalo de magnitude

    10^(-63499851) <= |D| < 10^(-63499850).

Logo a diferença não é zero, embora seja menor que 10 elevado a
−63.499.850. O índice não é uma posição comprovada de divergência dos
dígitos impressos, uma vez que transporte decimal e arredondamento podem
alterar a primeira diferença visível. Não materializamos 63 milhões de
casas nem afirmamos ter calculado a expansão decimal exata.

## Próximo passo

Investigar bases simbólicas mais gerais (coeficiente × potência, ou
polinômios esparsos), offsets assinados com cotas próprias, casos que
não ficam dentro da janela estreita, limites de custo por dígito de
offset, e um seletor que use a nova regra apenas se a entrada já vier
simbolicamente representada. Não alterar o motor NPC ou outras
operações para presumir essa estrutura sem validação.

## Continuação

A [etapa 5](problema-33-etapa5.md) generaliza a comparação para bases
decimais distintas, com cancelamento de grupos e avaliação esparsa.
