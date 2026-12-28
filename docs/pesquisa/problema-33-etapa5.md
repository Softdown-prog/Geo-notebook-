# TOPP 33 — etapa 5: comparação simbólica multibase e polinômios decimais esparsos

Geo Notebook / Rodrigo Lopes (Softdown / Softload), 28/12/2026.
Base Git examinada: 9bf2600eec56ffc98adaf40594dc937a545ed6b3.
Implementação própria, modular, sem dependências novas, fundamentada em
aritmética racional, classes quadráticas e resto de Taylor clássico,
continuação da [etapa 4](problema-33-etapa4.md).
Não reivindica descoberta das identidades matemáticas clássicas
ou solução universal do problema TOPP 33.

## Decisão e contrato

Na etapa anterior todos os radicandos estavam em torno da **mesma** base
10^E. Nesta etapa cada termo recebe seu próprio coeficiente da base,
expoente e deslocamento, e as cotas são agregadas como polinômios decimais
esparsos. Nenhuma potência de bilhões de dígitos é materializada.
O caminho anterior continua intacto; a nova regra recebe pedidos
explicitamente estruturados e não é aplicada silenciosamente aos NPCs.

```json
{"version":1,"op":"compareMultiBaseRadicalSums","args":[{"left":[{"mantissa":"1","exponent":999999999,"offset":"101","count":"1"}],"right":[{"mantissa":"1","exponent":999999997,"offset":"1","count":"10"}],"maxDegree":16,"maxBits":128}]}
```

Cada termo significa count × sqrt(mantissa × 10^exponent + offset).
mantissa: string inteira positiva canônica de até 128 dígitos;
offset: string inteira não negativa canônica de até 128 dígitos;
count: multiplicidade inteira positiva de até 32 dígitos.
exponent inteiro 0..1.000.000.000.000 (10^12), maxDegree 0..64,
maxBits 1..4096, até 128 termos compactos por lado.
Os expoentes de monômios intermediários permanecem inteiros seguros
(módulo inferior a 66×10^12 nos limites do contrato).
As bases e comprimentos de mantissa permitem representações maiores
que um trilhão de dígitos; o maior caso testado tem 10^12 dígitos.

- verified: result={sign,certificate}, sign=-1,0,1.
- inconclusive: result=null, diagnóstico de sobreposição das cotas,
  precisão de raízes pequenas insuficiente ou orçamento de recursos.
  Nunca confundir com igualdade.
- invalid: argumento malformado ou fora dos limites.
- Não retorna expansão decimal ou intervalo de magnitude absoluto nesta
  versão; o certificado de magnitude da etapa 4 permanece disponível
  para a família de base comum.

## 1. Normalização e cancelamento

Um termo grande com a=mantissa, E=exponent, o=offset e multiplicidade
assinada c (positiva à esquerda, negativa à direita) tem forma

    c sqrt(a*10^E+o) =
      c*sqrt(a*10^(E mod 2))*10^floor(E/2)*sqrt(1+(o/a)*10^(-E)).

Separe a raiz de um coeficiente pequeno de sua potência decimal.
Raízes pequenas são agrupadas por classes quadráticas **sem fatoração**:
sqrt(u) e sqrt(v) estão na mesma classe se u*v é quadrado perfeito.
Nesse caso sqrt(u)=(sqrt(u*v)/v)*sqrt(v). A classe racional é representada
por v=1; as demais por menor representante encontrado em ordem crescente.
O teste do quadrado usa raiz inteira apenas em produtos de coeficientes
pequenos ou radicandos finitos explicitamente limitados.

Para o>0, normalize a razão o/a para t*10^k, com 1<=t<10 racional e k
inteiro (por comprimento decimal e comparação exata). Assim, o
deslocamento relativo é δ=t*10^v, v=k−E. Agrupe por (classe,t,v).
A amplitude assinada do grupo é A=soma de w_i*10^s_i, com coeficientes
racionais pequenos w_i e expoentes s_i=floor(E_i/2). O grupo representa
sqrt(rep)*A*sqrt(1+δ). Se A=0 exatamente, todo o grupo cancela.

Isso permite comparar ou reconhecer identidades entre bases diferentes:

    sqrt(4N+4) = 2sqrt(N+1)
    sqrt(100N+100) = 10sqrt(N+1).

O segundo caso também cancela quando o fator 100 aparece por diferença
de dois no expoente. Se o=0, o termo é exato sem correção de Taylor.
Quando len(mantissa)+E<=256, materializa-se apenas o radicando **finito**
(de até 257 dígitos incluindo possível carry do offset) e usa-se a mesma
normalização quadrática sem Taylor. Essa estratégia resolve a campanha
de bases pequenas da etapa anterior, não é uma prova para entradas
arbitrárias de bilhões de dígitos.

## 2. Polinômios decimais esparsos

Para determinar o sinal de P=Σ r_i 10^e_i, agrupe potências iguais,
ordene expoentes do maior para o menor e mantenha um acumulador racional
a no expoente atual. Seja g a diferença para o próximo expoente e T a
soma dos módulos dos coeficientes restantes. Se

    |a| * 10^g > T,

o acumulador domina **todos** os termos restantes, pois estes estão em
expoentes menores ou iguais ao próximo. O sinal está certificado.
Caso contrário, alinhe somente o próximo termo por 10^g e prossiga.
A comparação escalada inspeciona comprimentos e prefixos dos inteiros
dos produtos cruzados, sem construir a potência g. Quando dominância
falha, o alinhamento é pequeno em relação ao tamanho do coeficiente;
o código impõe teto explícito de 24.000 casas em alinhamentos, teto
de 12.000 dígitos em numeradores/denominadores racionais e 16.384
monômios por polinômio limitado. Se um limite for excedido, retorna
inconclusivo com diagnóstico, sem tentativa de alocar uma potência
gigantesca. A rotina de materialização de 10^e também tem esse teto.

## 3. Agregação de cotas entre grupos

Para δ>=0, o valor sqrt(1+δ) está entre os polinômios de Taylor
consecutivos P_p e P_(p+1). (Sinal da derivada no resto de Lagrange,
como na etapa 3.) O termo j de P_p é binom(1/2,j)*t^j*10^(j*v).
Cada monômio do grupo soma o expoente j*v ao de sua amplitude,
multiplicando os coeficientes racionais. Agregue os centros de todos
os grupos por classe radical e expoente decimal.
Para a correção de ordem p+1, escolha limite inferior ou superior
pelo sinal da amplitude **inteira** do grupo multiplicado pelo sinal
do coeficiente binomial: invertem-se as cotas quando a amplitude é
negativa. Grupos que cancelaram exatamente não adicionam restos.
O resultado é uma cota inferior L e superior U que são somas de
polinômios esparsos multiplicados por raízes de representantes pequenos.

Primeiro calcule exatamente o sinal de cada polinômio de classe.
Se todos forem do mesmo sinal, a soma tem esse sinal sem calcular
uma aproximação de raiz. Caso coexistam classes positivas/negativas,
limite sqrt(rep) por [floor(sqrt(rep*2^(2b)))/2^b,
ceil(sqrt(rep*2^(2b)))/2^b], b=maxBits. Multiplique os limites
pelos polinômios com orientação adequada para preservar L e U;
agregue o polinômio racional resultante e use a comparação esparsa.
Se L>0 certifica-se +1; se U<0, −1; se L=U=0, igualdade;
de outro modo, tente os graus 0,1,2,4,... até maxDegree (incluído)
ou devolva inconclusive. Para nenhum grupo de Taylor ativo, só grau 0.
Aumentar maxBits ou maxDegree pode recuperar entradas inconclusivas,
mas não há garantia geral de que qualquer orçamento basta.

## 4. Certificado independente

O novo formato `geo-notebook-multibase-certificate` v1 vincula args,
método, grau, sinais conservadores das cotas e sinal final.
O verificador Python stdlib (`experiments/check-multibase-certificate.py`)
reconstrói os coeficientes binomiais com math.comb, os grupos com Fraction
e as raízes inteiras com math.isqrt. **Usa outra comparação esparsa:**
converte os coeficientes a inteiros por denominador comum e processa
expoentes em ordem crescente. Para avançar g casas, divide o acumulador
por 10^g com quociente floor e resto não negativo; se g superar os
dígitos do acumulador, o quociente é 0 (não negativo) ou −1 (negativo)
sem construir a potência. Guarda se algum resto não nulo foi descartado.
O sinal do carry final e do resto determina o sinal da expressão,
pois o resto acumulado está entre 0 e uma unidade da nova escala.
Esta verificação independente confronta o mecanismo de dominância
descendente em JavaScript. Não confia no resultado informado.

JSON Lines: um certificado por linha; 256 KiB por linha, limite
de denominador comum de 166.000 bits (aprox. 50 mil dígitos) no
comparador do checker. A entrada é validada de novo. Não é assinatura
digital, prova mecanizada da fórmula de Taylor ou serviço hostil de
produção. Um checker com orçamento insuficiente rejeita a conferência,
não afirma que o teorema é falso. Os certificados emitidos na campanha
passaram todos nesse checker.

## 5. Reprodução

```sh
node --test test/multibase-symbolic.test.mjs
node experiments/multibase-report.mjs
python3 experiments/check-multibase-certificate.py < docs/pesquisa/dados/problema-33-multibase-certificado.json
node --test
```

A referência experimental expandida (`experiments/multibase-reference.mjs`)
materializa bases somente quando E<=2000, calcula raízes inteiras
escaladas e refina intervalos diádicos, sem polinômios simbólicos,
para comparação de sinal. As diferenças finitas binomiais opostas
são casos clássicos construídos para testar cancelamentos: para ordem
k>=1 a magnitude da kth diferença de sqrt decresce com a base
(derivada de ordem k de sinal constante e módulo decrescente);
a família usa bases menores e maiores, com sinais opostos.

## Limitações e investigação

O limite de expoente é representacional, não uma promessa de tratar
todo número de um trilhão de dígitos: são expressões esparsas com
mantissas e offsets limitados. O custo cresce com quantidade de termos,
classes quadráticas, grau, dígitos dos coeficientes e precisão pequena.
Não calcula a expansão das raízes gigantes nem sua primeira casa
decimal divergente. A nova regra não dá cota geral polinomial para
o TOPP 33. Os casos inconclusivos recuperados da etapa 4 são
**aquela amostra** de bases pequenas, e a recuperação usa materialização
finita + classes quadráticas + intervalos, não um milagre de Taylor.
Outros casos podem permanecer inconclusivos, inclusive por precisão,
grau, recursos ou igualdade algébrica não reconhecida. Não alteramos
a semântica dos comparadores antigos. Próximo passo: certificar magnitude
esparsa multibase e investigar refinamento de precisão/classe por
orçamento, novos tipos de base esparsa, offsets assinados e famílias
adversariais em diferentes escalas.

## Resultados registrados

[Dados completos](dados/problema-33-multibase.json) e
[certificado multibase de um trilhão de dígitos](dados/problema-33-multibase-certificado.json).
Node 24.24.0, Linux x64 AMD EPYC 9V45, 9 CPUs disponíveis.
Medianas de três amostras, construção dos envelopes incluída,
verificação Python medida separadamente. O ensaio contém 24 grupos de
duas comparações, 6 escalas e ordens 6,16,32,64; uma comparação usa
mantissas iguais com expoentes distintos, outra mantissas 2 e 3,
expoentes distintos, deslocamentos/passo e sinais opostos.

| Dígitos do maior radicando | Ordem | Comparações verificadas | Tempo de 2 comparações (ms) | Maior certificado (bytes) |
|---:|---:|---:|---:|---:|
| 400 | 64 | 2/2 | 635,798 | 9.372 |
| 1.000 | 64 | 2/2 | 664,065 | 9.372 |
| 1.000.000 | 64 | 2/2 | 630,272 | 9.762 |
| 1.000.000.000 | 64 | 2/2 | 631,269 | 10.152 |
| 10.000.000.000 | 64 | 2/2 | 661,097 | 10.282 |
| 1.000.000.000.000 | 64 | 2/2 | 647,065 | 10.542 |

Todos os 48 casos da campanha de ordens 6–64, 36 casos de
identidades/perturbações/dominância entre bases e 4 casos com
deslocamentos de 121–122 dígitos foram certificados. A ordem 64
com mantissas 2 e 3 em escala de um trilhão de dígitos gerou
um certificado de 10.499 bytes (JSON compacto). As seis escalas
da tabela usaram no máximo 63 casas de alinhamento nesse grupo.
O custo multibase é substancialmente maior do que a regra especializada
da etapa 4; por exemplo, offsets explícitos de 122 dígitos e ordem 16
levaram aproximadamente 4,14–4,19 s por comparação e alinhamentos
até 1.785 casas. O tamanho do expoente por si só não exige trabalho
proporcional, mas a complexidade das mantissas e offsets importa.

### Recuperação dos inconclusivos

Reproduzir exatamente o gerador dos 300 casos dispersos da etapa 4:

| Estratégia | Verificados | Inconclusivos |
|---|---:|---:|
| Etapa 4 (base comum) | 85 | 215 |
| Etapa 5 (ramo finito e classes quadráticas) | 300 | 0 |

Os 215 foram recuperados, sem desacordo com raízes diádicas explícitas.
Outros três ensaios propositadamente restringiram orçamento: grau 0
para offsets perturbados de bases enormes, precisão 1 bit para
sqrt(2) vs sqrt(3), e grau 32 para ordem 64. Todos retornaram
inconclusivo; elevando para grau 1, 128 bits e grau 64 respectivamente,
os três foram resolvidos. Esse retrato não implica resolver todos
os casos futuros. Os 391 certificados da campanha foram aceitos
pelo checker Python (1.043,162 ms incluindo I/O/subprocesso).

### Comparação direta independente

Medianas de três rodadas, duas comparações por linha; cada referência
expande os radicandos e refina raízes, enquanto o algoritmo multibase
só avalia as raízes dos coeficientes pequenos. A referência não foi
executada em escala de milhões/bilhões/trilhões de dígitos.

| Dígitos | Ordem | Multibase (ms) | Diádico expandido (ms) | Bits máximos |
|---:|---:|---:|---:|---:|
| 400 | 6 | 2,356 | 16,652 | 8.192 |
| 400 | 7 | 2,283 | 49,359 | 16.384 |
| 400 | 16 | 21,433 | 319,422 | 32.768 |
| 1.000 | 6 | 2,204 | 140,636 | 32.768 |
| 1.000 | 7 | 2,676 | 172,378 | 32.768 |
| 1.000 | 16 | 16,967 | 1.007,915 | 65.536 |

Os doze sinais dessa comparação concordaram. Os ganhos nesta tabela
são contra a referência usada, não uma garantia para qualquer
algoritmo nem um ganho universal em jogos. Os tempos da tabela de
ordem 64 e de offsets grandes recomendam continuar a usar o seletor
especializado em base comum quando a entrada tiver a sua estrutura.

## Validação da integração

Onze testes novos isolados passaram, incluindo identidades multibase,
perturbações com bases de um trilhão de dígitos, precisão insuficiente,
ordens altas, campanha anterior, comparação expandida e rejeição de
certificados adulterados. Os HTMLs autônomos do parque e do laboratório
foram reconstruídos sem dependências externas.

Suíte integral final: 379/379 testes aprovados, zero falhas (16,594 s).
