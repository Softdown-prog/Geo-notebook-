# Etapa 6 — ordem decimal certificada da diferença multibase

Geo Notebook / Rodrigo Lopes (Softdown / Softload), 28/12/2026.
Base Git 480cade7400c13f925069b84f1544cde1105fe72.
A operação multiBaseMagnitude aceita os mesmos argumentos e limites da
[etapa 5](problema-33-etapa5.md). O comparador de sinal continua emitindo
certificados v1. A nova operação em src/multibase-symbolic.mjs reutiliza
as cotas dirigidas de Taylor e emite v2. Sem novas dependências.

```json
{"version":1,"op":"multiBaseMagnitude","args":[{"left":[{"mantissa":"1","exponent":999999999,"offset":"101","count":"1"}],"right":[{"mantissa":"1","exponent":999999997,"offset":"1","count":"10"}],"maxDegree":8,"maxBits":128}]}
```

Para D = soma esquerda menos soma direita, o exemplo tem sinal positivo
e order = −500000000. A convenção é floor(log10(|D|)).
Em result.magnitude os campos lowerPower10 e upperPower10Exclusive
garantem 10^lowerPower10 ≤ |D| < 10^upperPower10Exclusive.
Se a faixa inclui várias ordens, order é null e o intervalo continua
certificado. Para zero exato, sign=0 e magnitude=null.
Se o sinal ficar incerto, a operação devolve inconclusive. Uma entrada
inválida recebe invalid. O expoente mede tamanho absoluto e por si só
não localiza a primeira divergência entre expansões decimais das somas.

## Algoritmo e conferência

Conservar os dois polinômios racionais esparsos L e U da etapa 5,
inclusive quando todas as classes têm o mesmo sinal. O ramo de magnitude
precisa limitar também as raízes pequenas nesses casos. Se D>0 os extremos
do módulo são L e U. Se D<0 são −U e −L. Para cada extremo positivo P,
comparar P−10^e com zero inserindo um coeficiente no expoente e.
O expoente do coeficiente acumulado que sobrevive ao cancelamento dá
um palpite inicial. Expandir a busca por passos dobrados até cercar a
transição e usar bisseção inteira. Por monotonicidade, o último e
com P≥10^e satisfaz 10^e≤P<10^(e+1). Se os extremos têm ordens a e b,
o expoente procurado está em [a,b]. A cota superior exclusiva é b+1.
A regra de igualdade na potência exata é essencial.

Quando a faixa ainda é larga, tentar os graus seguintes até maxDegree
e reter a faixa mais estreita já comprovada. Os limites de recursos da
etapa 5 continuam valendo. Aumentar maxBits pode estreitar os intervalos
das raízes pequenas. O teste de sqrt(99) mostra duas ordens possíveis a
1 bit e só ordem 0 a 128 bits.

O verificador Python recompõe os extremos com Fraction, isqrt e transporte
decimal ascendente. Para cada extremo confere diretamente as duas
desigualdades nas potências vizinhas informadas. Não depende do palpite,
da busca ou do código JS. O certificado inclui args, grau, sinal, sinais
das cotas e magnitude. A verificação é sobre os argumentos do documento.
Preserve o pedido original para detectar substituição por outro pedido válido.

## Reprodução e evidência

```sh
node --test test/multibase-magnitude.test.mjs
node experiments/multibase-magnitude-report.mjs
python3 experiments/check-multibase-certificate.py < docs/pesquisa/dados/multibase-magnitude-certificado.json
node --test
```

[Relatório](dados/multibase-magnitude.json) e [certificado](dados/multibase-magnitude-certificado.json).
Node 24.24.0, Linux. As 24 diferenças finitas opostas usam mantissas 2 e 3,
expoentes E e E−2, ordens de cancelamento 6, 16, 32 e 64, em seis escalas.
Somadas às 300 entradas dispersas anteriores, foram 324 ordens únicas
e 324 certificados aceitos. Suíte completa com 385 testes aprovados.
Os testes de referência expandiram separadamente dez casos de 400 e 1.000
dígitos (ordens de cancelamento 1, 2, 6, 7, 16), usando intervalos decimais
por raiz inteira escalada. Ambos os extremos confirmaram cada ordem.
Os casos gigantes foram conferidos simbolicamente.

| Dígitos do maior radicando | Ordem decimal do módulo em cancelamento 64 |
|---:|---:|
| 400 | −25.154 |
| 1.000 | −63.254 |
| 1 milhão | −63.499.754 |
| 1 bilhão | −63.499.999.754 |
| 10 bilhões | −634.999.999.754 |
| 1 trilhão | −63.499.999.999.754 |

No último caso, o certificado JSON compacto ocupou 10.608 bytes.
Houve quatro comparações de limiar e o maior alinhamento foi de 64 casas.
O relatório inclui tempos individuais de execução, sensíveis à carga e ao
aquecimento do runtime. A escala corresponde à forma compacta a×10^E+offset.
A pesquisa geral do TOPP 33 continua aberta. Próximo passo possível é
refinar seletivamente maxBits em intervalos que cruzam potências de dez.
