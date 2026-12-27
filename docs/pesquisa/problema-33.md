# TOPP 33 — comparação e separação de somas de raízes

Projeto Geo Notebook · Rodrigo Lopes (Softdown / Softload)
Início da investigação: 27/12/2026 (horário de Brasília).
Base Git: 2984b793423b0b0868bc8e06a08b473b5f11a181.

## Enunciado e meta

Para inteiros positivos n e k, r(n,k) é o menor valor estritamente positivo
da diferença absoluta entre duas somas de k raízes de inteiros em [1,n].
Busca-se estimar r(n,k) por limites inferiores e superiores justos em n e k.
Um limite geral polinomial para o número de bits de separação implicaria
comparação de sinais em tempo polinomial. A existência dessa comparação
geral continua em aberto.

Referência de enunciado e estado: [TOPP 33](https://topp.openproblem.net/p33).
Ver também [Sum of Square Roots Problem](https://mathworld.wolfram.com/SumofSquareRootsProblem.html).
Não foram consultadas implementações de terceiros.

## Decisão antes da implementação

Manter JavaScript ESM e BigInt, sem dependências, e o núcleo racional existente.
Adicionar um módulo radical autônomo e uma experiência de enumeração finita
para medir r(n,k). O comparador trata a extensão natural a radicandos racionais
não negativos, útil para distâncias de pontos com coordenadas fracionárias.
O resultado exato é -1, 0 ou 1, com certificado reprodutível. Se o orçamento
de precisão for insuficiente, a resposta será inconclusiva.

### Abordagem proposta

1. Agrupar radicandos que diferem por um fator quadrado racional, sem fatorar
   inteiros. Verificar a razão reduzida pelo teste de quadrados perfeitos.
2. Somar coeficientes racionais com sinal dentro de cada grupo. Cancelamento
   de todos os grupos demonstra igualdade por identidade algébrica.
3. Produzir intervalos diádicos usando desigualdades de quadrados inteiros.
   Combinar limites com os sinais corretos. Refinar a precisão em potências
   de dois até que zero fique fora do intervalo ou que o orçamento termine.
4. Enumerar multiconjuntos de tamanho k em [1,n] para pequenos n,k, ordenar
   somas certificadamente, e comparar diferenças entre vizinhos distintos.
   Isso fornece mínimos exatos em domínios finitos quando todas as
   comparações forem certificadas, assim como testemunhas reproduzíveis.

É uma implementação independente de identidades algébricas e aritmética
intervalar clássicas. Não se afirma que a estratégia matemática seja inédita
ou que o problema geral tenha sido resolvido.

## Contrato operacional (implementado)

`verify({version:1, op:'compareRadicalSums', args:[left,right,maxBits]})`.

- left e right são listas de 0 a 64 radicandos racionais não negativos
  cada uma. Cada elemento é string inteira ou fração no formato anterior,
  até 128 dígitos por componente. Zero é permitido e lista vazia vale zero.
  Para comparar comprimentos de segmentos, fornecer seus quadrados.
- maxBits é inteiro JSON de 1 até 4096. Limita bits fracionários do intervalo,
  não tempo de execução nem tamanho dos inteiros internos.
- verified com result -1, 0 ou 1 indica que a soma esquerda é menor, igual
  ou maior respectivamente, com etapas verificáveis.
- inconclusive com result null e diagnostic precision_budget_exhausted indica
  intervalo ainda contendo zero. Nenhuma igualdade é inferida nessa situação.
- invalid rejeita lista, radicando, orçamento ou aridade inválidos.

Os demais estados e operações do contrato v1 são preservados. Consumidores
devem aceitar o novo estado inconclusive. O retorno contém apenas strings,
números inteiros pequenos, booleanos, listas e objetos JSON.

```js
import {verify} from './src/verify.mjs'
const response = verify({
  version: 1,
  op: 'compareRadicalSums',
  args: [['2','8'], ['18'], 128]
})
console.log(response.status, response.result) // verified 0
```

## Justificativa matemática do certificado

Se a e b são racionais positivos, e a/b = t² com t racional positivo,
então sqrt(a) = t sqrt(b). O módulo calcula t por raízes inteiras do
numerador e denominador reduzidos, com teste de quadrado perfeito. Isso
permite incluir radicandos grandes sem decompor em fatores primos.
Radicandos iguais são agregados antes dessa busca.

O primeiro passo do certificado registra as atribuições (radicando,
multiplicidade com sinal, representante, fator) e a lista de grupos de
coeficiente não nulo. Para revalidar, conferir a contagem de cada radicando
da entrada (ignorando zeros), verificar a identidade a=b*t² com t>0,
somar os coeficientes com sinal e conferir a forma agrupada.
Se a lista fica vazia, o cancelamento é uma demonstração exata.
A independência linear sobre Q de raízes de inteiros positivos distintos
livres de quadrados (propriedade clássica de extensões multiquadráticas)
também implica que uma forma não vazia de classes quadradas distintas
é não nula. A validade dos certificados não precisa assumir essa
independência: basta a identidade acima e os limites seguintes.

Para um componente c sqrt(b), considerar v=b*c²=p/q>0 e o sinal de c.
Para B bits fracionários, calcular f=floor(sqrt(floor(2^(2B)*p/q))).
O limite superior h é f se f²*q=2^(2B)*p, caso contrário f+1.

Logo f²*q <= 2^(2B)*p <= h²*q e f,h não negativos; portanto
f/2^B <= sqrt(v) <= h/2^B. Ao subtrair um componente, inverter seus
limites: [-h,-f]/2^B. A soma dos limites fornece [L,U]/2^B para
a diferença das somas. Se L>0, a diferença é positiva; se U<0, negativa.
Se L=U=0, é nula. Cada etapa registra B, L, U e todos os intervalos de
componentes; basta verificar as desigualdades com BigInt.
As strings calculadas internamente podem ultrapassar o limite de 128
dígitos da entrada.

A largura é no máximo m/2^B, onde m é a quantidade de grupos não nulos.
A raiz inteira usa iteração de Newton inteira, partindo de uma potência de
dois acima da raiz e decrescendo até o inteiro cujo quadrado limita n.
A geometria anterior passou a reutilizar src/roots.mjs.

Não há erro de arredondamento de ponto flutuante nas decisões de sinal.
Math.ceil opera somente sobre contagem de bits (inteiro pequeno).
Com m termos distintos, o agrupamento usa no máximo ordem m² de testes
de razões, cada um com custo dependente do comprimento em bits.
A busca intervalar usa 8, 16, 32, ... bits, truncada no limite informado
(começando pelo limite se menor que 8). Um custo em função da precisão
atingida não demonstra custo polinomial no tamanho original da entrada.

### Limite teórico de referência para a pesquisa

Para radicandos inteiros 1..n e k termos por lado, uma diferença não nula
alfa é inteiro algébrico no corpo K gerado pelas raízes usadas. Se houver
m radicandos distintos, o grau D=[K:Q] é no máximo 2^m, pois cada extensão
por raiz quadrada aumenta o grau no máximo por dois. As imagens conjugadas
de cada raiz têm o mesmo módulo, portanto todo conjugado de alfa tem
módulo no máximo 2k*sqrt(n). A norma de alfa é inteiro não nulo, logo seu
módulo é pelo menos 1. Isolando alfa no produto dos D conjugados, obtém-se

    |alfa| >= (2k*sqrt(n))^(-(D-1)) >= (2k*n)^(-(2^m-1)).

Esta é uma estimativa elementar usando a norma algébrica. É muito fraca
quando m cresce e não resolve a questão do tempo polinomial.
Serve como ponto de partida para investigar graus menores, cancelamentos
estruturais e limites de separação mais fortes. O código atual não calcula
o corpo K nem usa a estimativa como certificado de sinal.

## Experimento finito implementado

`node experiments/problem33.mjs 20 3 128`

O programa enumera os multiconjuntos de tamanho k em [1,n], com repetição.
Ordenar os valores distintos é suficiente: o menor intervalo positivo
entre quaisquer dois valores aparece entre vizinhos consecutivos.
Para comparar dois intervalos U-L e V-W, compara-se U+W com V+L, usando
o mesmo núcleo sem aproximações. Cada empate é reconhecido pelo
comparador. Se uma única comparação ficar inconclusiva, o experimento
lança erro e nenhum mínimo é declarado. A enumeração é limitada a n<=100,
k<=4, n>=2 e até 2000 multiconjuntos; n=1 não possui separação positiva.
O programa retorna as duas somas testemunhas, o intervalo da diferença
e seu certificado; o mínimo global depende da ordenação e das
comparações exaustivas, reproduzíveis pelo comando, não apenas da testemunha.

Resultados nesta revisão, Node 24.24.0, orçamento de 128 bits.

| n | k | Combinações | Valores distintos | Comparações da busca | Maior B na busca | Testemunha superior | Testemunha inferior | Intervalo certificado (numeradores / 2^B) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 5 | 1 | 5 | 5 | 11 | 8 | 5 | 4 | [60,61] / 2^8 |
| 10 | 2 | 55 | 54 | 330 | 16 | 2,5 | 1,7 | [295,298] / 2^16 |
| 20 | 2 | 210 | 206 | 1473 | 16 | 10,11 | 5,18 | [12,16] / 2^16 |
| 20 | 3 | 1540 | 1445 | 15217 | 32 | 4,12,12 | 5,6,18 | [20713,20717] / 2^32 |
| 21 | 3 | 1771 | 1672 | 17959 | 32 | 6,21,21 | 14,15,16 | [1715,1719] / 2^32 |
| 13 | 4 | 1820 | 1670 | 19032 | 32 | 1,1,12,12 | 2,5,6,8 | [20713,20717] / 2^32 |

As testemunhas dos dois experimentos com n=20 coincidem com os exemplos
públicos do TOPP 33. Não são novos recordes. A diferença em n=20, k=3 tem magnitude
aproximada de 4,823e-6, com sinal confirmado pelo certificado.

Ao aumentar n de 20 para 21 mantendo k=3, o novo mínimo finito encontrado
é mais de 12 vezes menor (20713 > 12*1719, com denominador comum 2^32).
A magnitude fica em aproximadamente 3,998e-7. A busca em n=13,k=4
encontra a mesma magnitude de n=20,k=3, o que também pode ser verificado
por cancelamento e simplificação. Esses são resultados locais
reproduzidos pelo Geo Notebook, sem reivindicação de novidade científica.

Teste adversarial adicional: diferença sqrt(10^120+1)-sqrt(10^120).
Com orçamento 64, o resultado é inconclusivo. Com orçamento 512, o
verificador certifica sinal positivo já em 256 bits, mesmo que ambos
os comprimentos sejam indistinguíveis em precisão binária usual.

## Validação e continuidade

- Suíte original: 37 aprovados. Suíte ampliada: 57 aprovados, 0 falhas.
  Comando `node --test`.
- O teste de uma diferença próxima inicialmente esperava sinal invertido.
  Foi corrigido após verificar a orientação da diferença com aritmética
  decimal de 60 dígitos e revalidar as desigualdades inteiras. O cálculo
  decimal foi apenas conferência auxiliar, o teste reexecuta o certificado.
- A suíte inclui rechecagem das atribuições, coeficientes e intervalos sem
  usar a função de raiz; igualdade irracional, entradas inválidas, valores
  próximos, orçamento insuficiente, casos com mais de 128 dígitos internos,
  amostragem determinística de quadrados racionais, e enumeração finita.
- Navegador ainda não testado. O experimento usa Node; o núcleo não importa
  nenhum módulo específico do Node.
- Arquivos principais: src/roots.mjs, src/radicals.mjs, src/geometry.mjs,
  src/verify.mjs, src/contract.mjs, experiments/problem33.mjs,
  test/radicals.test.mjs e docs/pesquisa/. Histórico com
  `git log --oneline -- src/radicals.mjs`.

Próximo incremento: ampliar a enumeração com cache de comparações e
limites certificados, buscar famílias de diferenças pequenas e testar
hipóteses de separação em função de k e do número de classes quadradas.
Medir bits necessários, contagem de operações e custo em CPU/memória.
Só concluir uma melhoria geral após demonstração matemática e revisão
da literatura; instâncias finitas por si não resolvem TOPP 33.

## Continuação

A [etapa 2](problema-33-etapa2.md) ampliou os experimentos, desenvolveu certificados por momentos e limites inferiores sensíveis ao posto das classes quadradas. A implementação original desta etapa permanece disponível para comparação.
