# TOPP 33 — etapa 3: cancelamento de momentos com cotas dirigidas

Projeto Geo Notebook — Rodrigo Lopes (Softdown / Softload).
28/12/2026 (Brasília). Base remota examinada: `c6bbefb1055a6d39f4c53b4651d6f60d5603f5c9`.
Licença do repositório preservada. Nenhum serviço pago nem dependência externa.

## Decisão e arquitetura

A etapa 2 tinha um certificado de Taylor com resto simétrico na primeira
ordem não nula. Esta etapa implementa um algoritmo adaptativo original da
Softdown que agrega os restos com seu sinal, usando somente BigInt.
Não substitui o comparador público ou o formato de certificado anterior.

- `src/moment-sign.mjs`: emissor em JavaScript ESM, executável em Node e
  importável no navegador (sem API de Node).
- `experiments/check-moment-certificate.py`: verificador de outra linguagem,
  sem importar o motor; usa frações exatas da biblioteca padrão de Python.
- `experiments/problem33-moment-reference.mjs`: comparador diádico independente
  para referência experimental; agrupa apenas radicandos idênticos.
- `experiments/problem33-moment-report.mjs`: campanha determinística de
  desempenho e verificação cruzada.
- `test/moment-sign.test.mjs`: testes da pesquisa com verificação Python.

Entradas: duas listas de até 64 strings inteiras não negativas, canônicas,
de até 128 dígitos cada. Grau máximo adaptativo de 0 a 32 (padrão 12).
Os zeros e radicandos iguais em lados opostos são cancelados exatamente.
Se todos forem cancelados, a igualdade é certificada; se restarem termos,
o método tenta apenas sinais não nulos. Identidades como
sqrt(2)+sqrt(2)=sqrt(8) podem ficar inconclusivas; o comparador algébrico
anterior é o caminho de fallback. Não há conversão para Number nos
cálculos de sinal.

## Fundamento matemático e recorrência

Após cancelar, sejam N o menor radicando positivo ativo, x_i = n_i - N
e c_i as multiplicidades com sinal. O sinal procurado é o de

    D/sqrt(N) = sum_i c_i sqrt(1 + x_i/N).

Usamos a fórmula clássica de Taylor com resto de Lagrange para
f(t)=sqrt(1+t). Para t>=0 a derivada de ordem j>=1 tem sinal (-1)^(j-1).
Logo o valor verdadeiro está ENTRE os polinômios de Taylor consecutivos
P_p(t) e P_(p+1)(t), mesmo quando t>=1: não é necessário presumir
convergência da série infinita. Nessa região o intervalo pode ser muito
largo, mas permanece correto.

Denotamos M_j = sum_i c_i x_i^j, assim como P_j^+ = sum_{c_i>0} c_i x_i^j
e P_j^- = sum_{c_i<0} (-c_i) x_i^j. O coeficiente binomial clássico
binom(1/2,j), para j>=1, é

    k_j / 4^j,    k_j = 2*(-1)^(j-1)*Catalan(j-1).

Esta identidade segue do quociente de coeficientes binomiais consecutivos
e da recorrência inteira Catalan(j)=Catalan(j-1)*2*(2j-1)/(j+1), começando em 1.
Escolhendo T=4N, o numerador inteiro do polinômio agregado de grau p é

    H_0 = M_0
    H_j = T*H_(j-1) + k_j*M_j.

No passo p, sejam j=p+1, C=T*H_p e den=T^j. O limite inferior L/den
e superior U/den de D/sqrt(N) são:

    k_j>0: L=C-k_j*P_j^- ; U=C+k_j*P_j^+
    k_j<0: L=C+k_j*P_j^+ ; U=C-k_j*P_j^-.

Isso decorre da soma dos intervalos de Taylor, invertendo os limites
quando c_i<0. A desigualdade de sinal é certificada estritamente quando
L>0 ou U<0. Caso contrário, acumular mais um momento e tentar de novo.
As potências dos deslocamentos são atualizadas por multiplicação;
não se chama a raiz quadrada, não se fatora nem se reduz frações
durante a busca. O verificador Python recompõe o polinômio e os dois
limites **termo a termo** com Fraction, sem usar a recorrência inteira.
Ele confia explicitamente no teorema clássico do resto de Taylor;
não é uma prova formal mecanizada do teorema analítico.

A estratégia evita a precisão absoluta extrema em janelas estreitas.
O tamanho dos inteiros intermediários cresce com grau e dígitos de
N; o número de passos é limitado pelo orçamento. Não demonstra um
limite polinomial suficiente universal nem a resolução do TOPP 33.
Referências matemáticas: fórmula de Taylor com resto de Lagrange,
coeficientes binomiais generalizados e recorrência de Catalan; consulte
o contexto e referências da [etapa 2](problema-33-etapa2.md).
O código e a campanha foram escritos para este projeto; não se reivindica
novidade científica dessas identidades clássicas.

### Novo caso concreto

sqrt(2)+sqrt(4) versus 2*sqrt(3). A primeira diferença de momentos é na
ordem 2; o intervalo simétrico anterior ficou inconclusivo. O novo método
prova o sinal negativo na ordem 3. Ele também comprova a família de
sexta ordem registrada anteriormente e a sétima diferença finita com
64 termos por lado (coeficientes binomiais alternados de (1-z)^7).
A sétima construção é clássica; é um teste de escala e não uma descoberta
de uma nova identidade.

## Certificado transferível

A função compareMomentSigns(left,right,maxDegree) retorna:

- `verified`: result -1, 0 ou +1, diagnóstico e certificado JSON;
- `inconclusive`: result e certificate nulos (grau esgotado);
- `invalid`: entradas/budget inválidos, sem certificado.

Formato independente `geo-notebook-moment-certificate`, versão 1.
Contém args.left, args.right, método, sinal. Em directed-taylor,
inclui base, degree, firstNonzeroOrder, lower, upper, denominator;
as três últimas são strings de inteiros exatos. Elas limitam
D/sqrt(base), **não** D diretamente. Para método cancel-identical,
não há base ou limites: é recontada a identidade das listas.
O verificador exige o envelope exato, reconstrói a base e o primeiro
momento não nulo, compara limites e exige um intervalo estritamente
de um lado de zero. Não aceita a mera declaração de sinal.
Ele verifica a conclusão sobre os dados presentes no certificado,
não a origem/autoria, nem que as entradas realmente representem
o problema de um jogo; não há assinatura digital. Para detectar
substituição completa por outro certificado válido é preciso vincular
a entrada esperada separadamente.

Exemplo integral (JSON numa linha, inclui os radicandos com base 10^60):
[dados/problema-33-certificado-etapa3.json](dados/problema-33-certificado-etapa3.json).
Qualquer implementação que siga a especificação acima pode verificá-lo.
O verificador fornecido aceita JSON Lines (um certificado por linha),
responde um veredito por linha, retorna diagnóstico para dados inválidos,
restringe o grau e os comprimentos dos campos e limita a linha a 128 KiB.
Não foi projetado como serviço público hostil de produção.

```sh
# Suíte isolada (Node 24 + Python 3)
node --test test/moment-sign.test.mjs

# Certificado salvo
python3 experiments/check-moment-certificate.py < docs/pesquisa/dados/problema-33-certificado-etapa3.json

# Campanha reproduzível; não depende dos módulos antigos
node experiments/problem33-moment-report.mjs

# Comparação opcional com a implementação anterior em fonte JS válida
node experiments/problem33-moment-report.mjs --legacy
```

## Resultados registrados

[Dados e certificado de amostra](dados/problema-33-etapa3.json).
Node 24.24.0 e Python 3.12.16 em Linux x86-64; 300 casos por grupo,
uma rodada de aquecimento e mediana de cinco amostras, tempos totais por
grupo em milissegundos. O cronômetro inclui parsing, cálculo e
construção do resultado/certificado; a verificação Python é medida
separadamente. A referência diádica não agrupa classes quadradas.

| Grupo | Certificados/300 | Momentos dirigidos (ms) | Diádico até 4096 bits (ms) | Bits máximos usados pela referência |
|---|---:|---:|---:|---:|
| Janela pequena | 291 | 1,542 | 1,251 | 16 |
| Janela larga | 27 | 4,049 | 1,021 | 8 |
| Ordem 6, N≈10^30 | 300 | 4,591 | 68,477 | 1024 |
| Ordem 6, N≈10^60 | 300 | 3,643 | 175,521 | 2048 |
| Ordem 6, N≈10^120 | 300 | 6,003 | 486,330 | 4096 |
| Ordem 7, N≈10^120, 64 termos/lado | 300 | 12,598 | 421,421 | 4096 |

Todos os 1.800 resultados diádicos foram resolvidos, e os 1.518
certificados emitidos concordaram com eles e passaram no verificador
Python independente (987,929 ms para o lote, incluindo a comunicação
do processo e parsing de 6.947.443 bytes JSONL). Os 282 restantes foram
inconclusivos, não resultados negativos. A referência com 128 bits
não decidiu nenhuma das 1.200 instâncias de ordens 6 e 7 da campanha.

No grupo de ordem 6 com N≈10^120, o algoritmo dirigido levou cerca de
81 vezes menos tempo que a referência diádica independente (486,330/6,003)
e cerca de 6,2 vezes menos que o método anterior de momentos (37,118/6,003).
No grupo de ordem 7, a versão anterior de momentos não é aplicável
porque exige até oito termos por lado, enquanto o novo método decidiu
todos. A referência é mais rápida e mais completa nas janelas largas:
o fallback não é opcional num comparador geral. Não extrapolar as
razões de tempo a outros computadores ou jogos.

Os números de comparação opcional com o motor anterior foram obtidos
na cópia local em fonte JS válida. O corpo de compareRadicalSums e a
aritmética correspondem ao código anterior à alteração de sqrtInterval;
os hashes de radical-moments.mjs, rational.mjs e roots.mjs coincidem
com a base remota. Na base remota o blob de src/radicals.mjs
(`fce8c0807fd6b58a6e85c67f54c3932988991f9d`) contém literalmente texto
Base64 (confirmado pelo hash Git do texto). Assim, não é correto afirmar
que toda a main atual executa; a suíte local existente tem outras
alterações em andamento. Esta etapa não toca nesses arquivos. Os
novos testes e campanha padrão são intencionalmente independentes deles.

## Retomada

Próximo incremento: estudar seletor determinístico que reconhece janelas
estreitas e usa o método diádico primeiro em casos comuns; integrar o
certificado v1 de momentos ao contrato de rotas do motor de NPC somente
depois de restaurar e testar os arquivos da main. Comparar tempo de
decisão por quadro e memória em mapas reais, preservando o resultado
inconclusivo quando nenhum certificado for possível. Investigar também
cancelamento após normalização por classes quadradas ou raízes racionais.

O laboratório não afirma a resolução geral do problema 33. Resolve
classes de comparações particulares e oferece testemunhos verificáveis
independentemente do motor.

Validação local: `node --test test/moment-sign.test.mjs`: 8 testes
aprovados, incluindo 1.200 comparações diferenciais, rejeição de
adulterações e verificação independente de todos os certificados emitidos
nessa campanha. `node --test` na cópia de trabalho local com os módulos
anteriores em texto válido: 230 aprovados, 0 falhas (15,03 s). Não
equivale a uma execução da main remota em seu estado anterior.

## Continuação

A [etapa 4](problema-33-etapa4.md) acrescenta um contrato compacto separado
para radicandos 10^E+offset, sinal por primeiro momento sem expandir N e
certificado que independe da representação dos dígitos de N.
