import {
  DISTRIBUTIONS,
  createDefaultInputs,
  createDefaultSettings,
} from "./models.mjs";
import { formatPercent, formatValue } from "./numberFormatter.mjs";
import {
  calcular,
  converterNumero,
  formatDisplay,
} from "./probabilityEngine.mjs";

function uid() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `q_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function defaultRng(min, maxExclusive) {
  return Math.floor(Math.random() * (maxExclusive - min)) + min;
}

function clampInt(v, lo, hi) {
  return Math.max(lo, Math.min(hi, Math.round(v)));
}

function fmtDecimal(v, lang) {
  const raw =
    v % 1 === 0
      ? String(Math.trunc(v))
      : Number(v.toFixed(4)).toString();
  return lang === "en" ? raw : raw.replace(".", ",");
}

function fmtPct(p, lang) {
  const pct = p * 100.0;
  if (Math.abs(pct - Math.round(pct)) < 1e-6) {
    return `${Math.round(pct)}%`;
  }
  const s = Number(pct.toFixed(1)).toString();
  return `${lang === "en" ? s : s.replace(".", ",")}%`;
}

function discreteAskClause(calcType, k, a, b, incluirA, incluirB, itemPlural, lang) {
  const [ptItem, enItem, esItem] = itemPlural;
  switch (calcType) {
    case "igual":
      return lang === "en"
        ? `exactly ${k} ${enItem}`
        : lang === "es"
          ? `exactamente ${k} ${esItem}`
          : `exatamente ${k} ${ptItem}`;
    case "menor_igual":
      return lang === "en"
        ? `at most ${k} ${enItem}`
        : lang === "es"
          ? `como máximo ${k} ${esItem}`
          : `no máximo ${k} ${ptItem}`;
    case "maior_igual":
      return lang === "en"
        ? `at least ${k} ${enItem}`
        : lang === "es"
          ? `al menos ${k} ${esItem}`
          : `pelo menos ${k} ${ptItem}`;
    case "menor":
      return lang === "en"
        ? `fewer than ${k} ${enItem}`
        : lang === "es"
          ? `menos de ${k} ${esItem}`
          : `menos de ${k} ${ptItem}`;
    case "maior":
      return lang === "en"
        ? `more than ${k} ${enItem}`
        : lang === "es"
          ? `más de ${k} ${esItem}`
          : `mais de ${k} ${ptItem}`;
    case "intervalo":
      if (incluirA && incluirB) {
        return lang === "en"
          ? `between ${a} and ${b} ${enItem} (inclusive)`
          : lang === "es"
            ? `entre ${a} y ${b} ${esItem} (inclusive)`
            : `entre ${a} e ${b} ${ptItem} (inclusive)`;
      }
      if (!incluirA && incluirB) {
        return lang === "en"
          ? `more than ${a} and at most ${b} ${enItem} (${a} < X ≤ ${b})`
          : lang === "es"
            ? `más de ${a} y como máximo ${b} ${esItem} (${a} < X ≤ ${b})`
            : `mais de ${a} e no máximo ${b} ${ptItem} (${a} < X ≤ ${b})`;
      }
      if (incluirA && !incluirB) {
        return lang === "en"
          ? `at least ${a} and fewer than ${b} ${enItem} (${a} ≤ X < ${b})`
          : lang === "es"
            ? `al menos ${a} y menos de ${b} ${esItem} (${a} ≤ X < ${b})`
            : `pelo menos ${a} e menos de ${b} ${ptItem} (${a} ≤ X < ${b})`;
      }
      return lang === "en"
        ? `strictly between ${a} and ${b} ${enItem} (${a} < X < ${b})`
        : lang === "es"
          ? `estrictamente entre ${a} y ${b} ${esItem} (${a} < X < ${b})`
          : `estritamente entre ${a} e ${b} ${ptItem} (${a} < X < ${b})`;
    default:
      return "";
  }
}

function generateBinomial(lang, randInt) {
  const nList = [6, 8, 10, 12, 15, 16, 20];
  const n = nList[randInt(0, nList.length)];
  const pChoices = [0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.7, 0.75, 0.8];
  const p = pChoices[randInt(0, pChoices.length)];
  const pStr = fmtPct(p, lang);

  const types = ["igual", "menor_igual", "maior_igual", "menor", "maior", "intervalo"];
  const calcType = types[randInt(0, types.length)];

  const mu = clampInt(n * p, 1, n - 1);
  let k;
  if (calcType === "menor") {
    k = clampInt(mu + randInt(0, 3), 2, n - 1);
  } else if (calcType === "maior") {
    k = clampInt(mu + randInt(-1, 2), 1, n - 2);
  } else {
    k = clampInt(mu + randInt(-2, 3), 1, n - 1);
  }
  const a = Math.max(1, mu - randInt(1, 3));
  const b = Math.min(n - 1, a + randInt(2, 5));
  const incluirA = randInt(0, 2) === 1;
  const incluirB = randInt(0, 2) === 1;

  const scenario = randInt(0, 4);
  const itemNames =
    scenario === 0
      ? ["peças defeituosas", "defective parts", "piezas defectuosas"]
      : scenario === 1
        ? ["questões corretas", "correct answers", "preguntas correctas"]
        : scenario === 2
          ? ["lances livres convertidos", "made free throws", "tiros libres acertados"]
          : ["clientes que realizam compra", "customers who make a purchase", "clientes que compran"];

  const ask = discreteAskClause(calcType, k, a, b, incluirA, incluirB, itemNames, lang);

  let statement;
  if (scenario === 0) {
    statement =
      lang === "en"
        ? `In a production line, each part is independently defective with probability ${pStr}. Selecting a sample of ${n} parts, what is the probability of finding ${ask}?`
        : lang === "es"
          ? `En una línea de producción, la probabilidad de que una pieza sea defectuosa es del ${pStr}, de forma independiente. Al seleccionar ${n} piezas, ¿cuál es la probabilidad de encontrar ${ask}?`
          : `Em uma linha de produção, a probabilidade de uma peça sair defeituosa é de ${pStr}, de forma independente. Selecionando uma amostra de ${n} peças, qual é a probabilidade de encontrar ${ask}?`;
  } else if (scenario === 1) {
    statement =
      lang === "en"
        ? `A student guesses independently on a multiple-choice quiz with ${n} questions, where the probability of answering each question correctly is ${pStr}. What is the probability of getting ${ask}?`
        : lang === "es"
          ? `Un estudiante responde al azar un examen de ${n} preguntas independientes, donde la probabilidad de acierto en cada una es del ${pStr}. ¿Cuál es la probabilidad de obtener ${ask}?`
          : `Um estudante responde ao acaso a uma prova objetiva com ${n} questões independentes, onde a probabilidade de acerto em cada questão é de ${pStr}. Qual a probabilidade de ele obter ${ask}?`;
  } else if (scenario === 2) {
    statement =
      lang === "en"
        ? `A basketball player makes ${pStr} of their free throws independently. In a series of ${n} attempts, what is the probability of scoring ${ask}?`
        : lang === "es"
          ? `Un jugador de baloncesto encesta el ${pStr} de sus tiros libres de forma independiente. En una serie de ${n} lanzamientos, ¿cuál es la probabilidad de lograr ${ask}?`
          : `Um jogador de basquete tem aproveitamento de ${pStr} nos lances livres. Em uma série de ${n} arremessos independentes, qual a probabilidade de marcar ${ask}?`;
  } else {
    statement =
      lang === "en"
        ? `In an online store, ${pStr} of visitors independently complete a purchase. Observing ${n} visitors, what is the probability of having ${ask}?`
        : lang === "es"
          ? `En una tienda virtual, el ${pStr} de los visitantes realiza una compra de forma independiente. Al observar ${n} visitantes, ¿cuál es la probabilidad de tener ${ask}?`
          : `Em uma loja virtual, ${pStr} dos visitantes concluem uma compra, de modo independente. Observando ${n} visitantes, qual a probabilidade de termos ${ask}?`;
  }

  const hint =
    lang === "en"
      ? `Binomial model: n = ${n} fixed independent trials with constant success probability p = ${fmtDecimal(p, lang)}.`
      : lang === "es"
        ? `Modelo Binomial: n = ${n} intentos fijos e independientes con probabilidad constante p = ${fmtDecimal(p, lang)}.`
        : `Modelo Binomial: n = ${n} tentativas fixas e independentes, com probabilidade constante p = ${fmtDecimal(p, lang)}.`;

  return {
    calcType,
    inputs: createDefaultInputs({
      n: String(n),
      p: String(p),
      k: String(k),
      a: String(a),
      b: String(b),
      incluir_a: incluirA,
      incluir_b: incluirB,
    }),
    statement,
    hint,
  };
}

function generateBinomialNormal(lang, randInt) {
  const nChoices = [80, 100, 120, 150, 200, 250];
  const n = nChoices[randInt(0, nChoices.length)];
  const pChoices = [0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.7];
  const p = pChoices[randInt(0, pChoices.length)];
  const pStr = fmtPct(p, lang);
  const mu = n * p;
  const sigma = Math.sqrt(mu * (1.0 - p));

  const types = ["menor_igual", "maior_igual", "menor", "maior", "igual", "intervalo"];
  const calcType = types[randInt(0, types.length)];
  const shift = randInt(-2, 3);
  const k = clampInt(mu + shift * (sigma * 0.5), 5, n - 5);
  const a = clampInt(mu - sigma * 1.0, 2, n - 10);
  const b = clampInt(mu + sigma * 1.0, a + 3, n - 2);
  const incluirA = true;
  const incluirB = true;

  const scenario = randInt(0, 3);
  const itemNames =
    scenario === 0
      ? ["eleitores favoráveis", "supporters", "votantes a favor"]
      : scenario === 1
        ? ["passageiros que comparecem", "passengers who show up", "pasajeros que se presentan"]
        : ["unidades aprovadas", "approved units", "unidades aprobadas"];
  const ask = discreteAskClause(calcType, k, a, b, incluirA, incluirB, itemNames, lang);

  let statement;
  if (scenario === 0) {
    statement =
      lang === "en"
        ? `In a city, ${pStr} of voters support a proposal. In a random sample of ${n} voters, use the Normal approximation to the Binomial (with continuity correction) to find the probability of having ${ask}.`
        : lang === "es"
          ? `En una ciudad, el ${pStr} de los votantes apoya una propuesta. En una muestra aleatoria de ${n} votantes, usa la aproximación de la Binomial por la Normal (con corrección de continuidad) para hallar la probabilidad de tener ${ask}.`
          : `Em uma cidade, ${pStr} dos eleitores apoiam uma proposta. Em uma amostra aleatória de ${n} eleitores, utilize a aproximação da Binomial pela Normal (com correção de continuidade) para calcular a probabilidade de haver ${ask}.`;
  } else if (scenario === 1) {
    statement =
      lang === "en"
        ? `An airline knows that ${pStr} of ticketed passengers show up for boarding. For a flight with ${n} independent bookings, use the Normal approximation to the Binomial (with continuity correction) to estimate the probability of ${ask}.`
        : lang === "es"
          ? `Una aerolínea sabe que el ${pStr} de los pasajeros con reserva se presenta al embarque. Para un vuelo con ${n} reservas independientes, usa la aproximación Normal de la Binomial (con corrección de continuidad) para calcular la probabilidad de que haya ${ask}.`
          : `Uma companhia aérea sabe que ${pStr} dos passageiros com reserva comparecem ao embarque. Para um voo com ${n} reservas independentes, use a aproximação Normal da Binomial (com correção de continuidade) para estimar a probabilidade de termos ${ask}.`;
  } else {
    statement =
      lang === "en"
        ? `In a batch of ${n} manufactured components, each unit passes quality control independently with probability ${pStr}. Using the Normal approximation to the Binomial (with continuity correction), what is the probability of getting ${ask}?`
        : lang === "es"
          ? `En un lote de ${n} componentes fabricados, cada unidad aprueba el control de calidad de forma independiente con probabilidad ${pStr}. Aplicando la aproximación de la Binomial por la Normal (con corrección de continuidad), ¿cuál es la probabilidad de obtener ${ask}?`
          : `Em um lote de ${n} componentes produzidos, cada unidade tem probabilidade ${pStr} de passar no teste de qualidade. Aplicando a aproximação da Binomial pela Normal (com correção de continuidade), qual a probabilidade de obter ${ask}?`;
  }

  const hint =
    lang === "en"
      ? `Check np = ${fmtDecimal(mu, lang)} ≥ 5 and n(1-p) ≥ 5. Use Y ~ N(μ = np, σ² = np(1-p)) with continuity correction (±0.5).`
      : lang === "es"
        ? `Verifica np = ${fmtDecimal(mu, lang)} ≥ 5 y n(1-p) ≥ 5. Usa Y ~ N(μ = np, σ² = np(1-p)) con corrección de continuidad (±0,5).`
        : `Verifique np = ${fmtDecimal(mu, lang)} ≥ 5 e n(1-p) ≥ 5. Use Y ~ N(μ = np, σ² = np(1-p)) com correção de continuidade (±0,5).`;

  return {
    calcType,
    inputs: createDefaultInputs({
      n: String(n),
      p: String(p),
      k: String(k),
      a: String(a),
      b: String(b),
      incluir_a: incluirA,
      incluir_b: incluirB,
      correcao_continuidade: true,
    }),
    statement,
    hint,
  };
}

function generatePoisson(lang, randInt) {
  const useFactor = randInt(0, 2) === 1;
  const lamChoices = [2.0, 3.0, 4.0, 6.0, 8.0, 10.0, 12.0];
  const lamRate = lamChoices[randInt(0, lamChoices.length)];
  const factorChoices = [
    [0.25, ["15 minutos", "15 minutes", "15 minutos"]],
    [0.5, ["30 minutos", "30 minutes", "30 minutos"]],
  ];
  const factorChoice = useFactor
    ? factorChoices[randInt(0, 2)]
    : [1.0, ["1 hora", "1 hour", "1 hora"]];
  const factor = factorChoice[0];
  const effLam = lamRate * factor;
  const lamDisplay = fmtDecimal(lamRate, lang);

  const types = ["igual", "menor_igual", "maior_igual", "menor", "maior", "intervalo"];
  const calcType = types[randInt(0, types.length)];
  const center = Math.max(1, Math.round(effLam));
  const k = clampInt(center + randInt(-1, 3), 1, Math.max(3, center + 4));
  const a = Math.max(0, center - 1);
  const b = Math.max(a + 2, center + 2);
  const incluirA = randInt(0, 2) === 1;
  const incluirB = randInt(0, 2) === 1;

  const scenario = randInt(0, 3);
  const itemNames =
    scenario === 0
      ? ["chamadas", "calls", "llamadas"]
      : scenario === 1
        ? ["clientes na fila", "arriving customers", "clientes que llegan"]
        : ["requisições no servidor", "server requests", "solicitudes al servidor"];
  const ask = discreteAskClause(calcType, k, a, b, incluirA, incluirB, itemNames, lang);

  let statement;
  if (scenario === 0) {
    statement =
      lang === "en"
        ? `A call center receives an average of ${lamDisplay} calls per hour following a Poisson process. What is the probability of receiving ${ask} during a ${factorChoice[1][1]} interval?`
        : lang === "es"
          ? `Un centro de llamadas recibe en promedio ${lamDisplay} llamadas por hora según un proceso de Poisson. ¿Cuál es la probabilidad de recibir ${ask} en un intervalo de ${factorChoice[1][2]}?`
          : `Uma central de atendimento recebe, em média, ${lamDisplay} chamadas por hora, segundo uma distribuição de Poisson. Qual a probabilidade de receber ${ask} em um intervalo de ${factorChoice[1][0]}?`;
  } else if (scenario === 1) {
    statement =
      lang === "en"
        ? `Customers arrive at a checkout counter following a Poisson distribution with an average rate of ${lamDisplay} customers per hour. What is the probability of ${ask} in ${factorChoice[1][1]}?`
        : lang === "es"
          ? `Los clientes llegan a una caja siguiendo una distribución de Poisson con una tasa media de ${lamDisplay} clientes por hora. ¿Cuál es la probabilidad de que lleguen ${ask} en ${factorChoice[1][2]}?`
          : `Clientes chegam a um caixa seguindo uma distribuição de Poisson com taxa média de ${lamDisplay} clientes por hora. Qual a probabilidade de chegarem ${ask} em ${factorChoice[1][0]}?`;
  } else {
    const unitPt = factor === 0.25 ? "15 segundos" : factor === 0.5 ? "30 segundos" : "1 minuto";
    const unitEn = factor === 0.25 ? "15 seconds" : factor === 0.5 ? "30 seconds" : "1 minute";
    const unitEs = unitPt;
    statement =
      lang === "en"
        ? `A web server receives an average of ${lamDisplay} requests per minute (Poisson model). Under the same rate, what is the probability of ${ask} occurring in ${unitEn}?`
        : lang === "es"
          ? `Un servidor web recibe en promedio ${lamDisplay} solicitudes por minuto (modelo de Poisson). Con la misma tasa, ¿cuál es la probabilidad de observar ${ask} en ${unitEs}?`
          : `Um servidor web recebe em média ${lamDisplay} requisições por minuto (modelo de Poisson). Considerando o mesmo padrão, qual a probabilidade de ocorrerem ${ask} em ${unitPt}?`;
  }

  const hint =
    lang === "en"
      ? factor !== 1.0
        ? `Poisson distribution: scale the rate to the requested interval (λ_eff = ${lamDisplay} × ${fmtDecimal(factor, lang)} = ${fmtDecimal(effLam, lang)}).`
        : `Poisson distribution with λ = ${lamDisplay}.`
      : lang === "es"
        ? factor !== 1.0
          ? `Distribución de Poisson: ajusta la tasa al intervalo pedido (λ_ef = ${lamDisplay} × ${fmtDecimal(factor, lang)} = ${fmtDecimal(effLam, lang)}).`
          : `Distribución de Poisson con λ = ${lamDisplay}.`
        : factor !== 1.0
          ? `Distribuição de Poisson: ajuste a taxa para o intervalo pedido (λ_efetivo = ${lamDisplay} × ${fmtDecimal(factor, lang)} = ${fmtDecimal(effLam, lang)}).`
          : `Distribuição de Poisson com λ = ${lamDisplay}.`;

  return {
    calcType,
    inputs: createDefaultInputs({
      lam: String(lamRate),
      fator_intervalo: factor !== 1.0 ? String(factor) : "",
      k: String(k),
      a: String(a),
      b: String(b),
      incluir_a: incluirA,
      incluir_b: incluirB,
    }),
    statement,
    hint,
  };
}

function generateGeometric(lang, randInt) {
  const pChoices = [0.15, 0.2, 0.25, 0.3, 0.4, 0.5];
  const p = pChoices[randInt(0, pChoices.length)];
  const pStr = fmtPct(p, lang);
  const contaFracassos = randInt(0, 2) === 1;

  const types = ["igual", "menor_igual", "maior_igual", "menor", "maior"];
  const calcType = types[randInt(0, types.length)];
  const k = contaFracassos ? randInt(1, 6) : randInt(2, 7);
  const scenario = randInt(0, 3);

  let statement;
  if (contaFracassos) {
    const clause =
      calcType === "igual"
        ? lang === "en"
          ? `exactly ${k} failures`
          : lang === "es"
            ? `exactamente ${k} fracasos`
            : `exatamente ${k} fracassos`
        : calcType === "menor_igual"
          ? lang === "en"
            ? `at most ${k} failures`
            : lang === "es"
              ? `como máximo ${k} fracasos`
              : `no máximo ${k} fracassos`
          : calcType === "maior_igual"
            ? lang === "en"
              ? `at least ${k} failures`
              : lang === "es"
                ? `al menos ${k} fracasos`
                : `pelo menos ${k} fracassos`
            : calcType === "menor"
              ? lang === "en"
                ? `fewer than ${k} failures`
                : lang === "es"
                  ? `menos de ${k} fracasos`
                  : `menos de ${k} fracassos`
              : lang === "en"
                ? `more than ${k} failures`
                : lang === "es"
                  ? `más de ${k} fracasos`
                  : `mais de ${k} fracassos`;

    if (scenario === 0) {
      statement =
        lang === "en"
          ? `A salesperson has a ${pStr} chance of closing a deal on each independent call. What is the probability of having ${clause} before the first sale?`
          : lang === "es"
            ? `Un vendedor tiene una probabilidad del ${pStr} de cerrar una venta en cada llamada independiente. ¿Cuál es la probabilidad de tener ${clause} antes de la primera venta?`
            : `Um vendedor tem chance de ${pStr} de fechar uma venda em cada ligação independente. Qual a probabilidade de ocorrerem ${clause} antes da primeira venda?`;
    } else if (scenario === 1) {
      statement =
        lang === "en"
          ? `The chance of hitting a target on each independent shot is ${pStr}. What is the probability of missing ${clause} before the first hit?`
          : lang === "es"
            ? `La probabilidad de acertar un blanco en cada disparo independiente es del ${pStr}. ¿Cuál es la probabilidad de fallar ${clause} antes del primer acierto?`
            : `A chance de acertar um alvo em cada disparo independente é de ${pStr}. Qual a probabilidade de um atirador errar ${clause} antes de conseguir o primeiro acerto?`;
    } else {
      statement =
        lang === "en"
          ? `Each independent connection attempt succeeds with probability ${pStr}. What is the probability of encountering ${clause} before the first successful connection?`
          : lang === "es"
            ? `Cada intento independiente de conexión tiene éxito con probabilidad ${pStr}. ¿Cuál es la probabilidad de tener ${clause} antes de la primera conexión exitosa?`
            : `Cada tentativa independente de conexão a um servidor tem sucesso com probabilidade ${pStr}. Qual a probabilidade de haver ${clause} até que ocorra a primeira conexão bem-sucedida?`;
    }
  } else {
    const clause =
      calcType === "igual"
        ? lang === "en"
          ? `on exactly trial #${k}`
          : lang === "es"
            ? `exactamente en el intento n.º ${k}`
            : `exatamente na ${k}ª tentativa`
        : calcType === "menor_igual"
          ? lang === "en"
            ? `on or before trial #${k} (at most ${k} trials)`
            : lang === "es"
              ? `como máximo en el intento ${k}`
              : `até a ${k}ª tentativa (no máximo ${k} tentativas)`
          : calcType === "maior_igual"
            ? lang === "en"
              ? `on trial #${k} or later (at least ${k} trials)`
              : lang === "es"
                ? `en al menos ${k} intentos`
                : `a partir da ${k}ª tentativa (pelo menos ${k} tentativas)`
            : calcType === "menor"
              ? lang === "en"
                ? `before trial #${k} (fewer than ${k} trials)`
                : lang === "es"
                  ? `en menos de ${k} intentos`
                  : `antes da ${k}ª tentativa (menos de ${k} tentativas)`
              : lang === "en"
                ? `after more than ${k} trials`
                : lang === "es"
                  ? `después de más de ${k} intentos`
                  : `após mais de ${k} tentativas`;

    if (scenario === 0) {
      statement =
        lang === "en"
          ? `An inspector tests items independently, where each item is defective with probability ${pStr}. What is the probability of finding the first defective item ${clause}?`
          : lang === "es"
            ? `Un inspector prueba piezas de forma independiente, donde cada pieza es defectuosa con probabilidad ${pStr}. ¿Cuál es la probabilidad de hallar la primera pieza defectuosa ${clause}?`
            : `Um inspetor testa peças independentemente, onde cada peça apresenta defeito com probabilidade ${pStr}. Qual a probabilidade de encontrar a primeira peça defeituosa ${clause}?`;
    } else if (scenario === 1) {
      statement =
        lang === "en"
          ? `A candidate takes independent interviews with a ${pStr} pass rate each. What is the probability of getting the first pass ${clause}?`
          : lang === "es"
            ? `Un candidato realiza entrevistas independientes con probabilidad de aprobación del ${pStr}. ¿Cuál es la probabilidad de lograr la primera aprobación ${clause}?`
            : `Um candidato realiza entrevistas independentes com probabilidade de aprovação de ${pStr} em cada uma. Qual a probabilidade de conseguir a primeira aprovação ${clause}?`;
    } else {
      statement =
        lang === "en"
          ? `In a game, each independent box gives a rare item with probability ${pStr}. What is the probability that the first rare item appears ${clause}?`
          : lang === "es"
            ? `En un juego, cada intento independiente otorga un objeto raro con probabilidad ${pStr}. ¿Cuál es la probabilidad de obtener el primer objeto raro ${clause}?`
            : `Em um jogo, a chance de obter um item raro em cada abertura independente é de ${pStr}. Qual a probabilidade de o primeiro item raro sair ${clause}?`;
    }
  }

  const hint =
    lang === "en"
      ? contaFracassos
        ? `Geometric distribution counting FAILURES before the 1st success (trials = failures + 1), with p = ${fmtDecimal(p, lang)}.`
        : `Geometric distribution counting trials until the 1st success (k ≥ 1), with p = ${fmtDecimal(p, lang)}.`
      : lang === "es"
        ? contaFracassos
          ? `Distribución Geométrica contando FRACASOS antes del 1.er éxito (intentos = fracasos + 1), con p = ${fmtDecimal(p, lang)}.`
          : `Distribución Geométrica contando intentos hasta el 1.er éxito (k ≥ 1), con p = ${fmtDecimal(p, lang)}.`
        : contaFracassos
          ? `Distribuição Geométrica contando FRACASSOS antes do 1º sucesso (X = tentativas - 1), com p = ${fmtDecimal(p, lang)}.`
          : `Distribuição Geométrica contando tentativas até o 1º sucesso (k ≥ 1), com p = ${fmtDecimal(p, lang)}.`;

  return {
    calcType,
    inputs: createDefaultInputs({
      p: String(p),
      k: String(k),
      conta_fracassos: contaFracassos,
    }),
    statement,
    hint,
  };
}

function generateNormal(lang, randInt) {
  const scenarios = [
    [100.0, 15.0, ["pontuação no teste", "test score", "puntaje de la prueba"]],
    [170.0, 8.0, ["altura (em cm)", "height (in cm)", "estatura (en cm)"]],
    [500.0, 20.0, ["volume (em mL)", "volume (in mL)", "volumen (en mL)"]],
    [40.0, 5.0, ["tempo de entrega (em min)", "delivery time (in min)", "tiempo de entrega (en min)"]],
  ];
  const [mu, sigma, [ptMetric, enMetric, esMetric]] = scenarios[randInt(0, scenarios.length)];
  const useVariance = randInt(0, 4) === 0;
  const variancia = sigma * sigma;

  const types = ["menor_igual", "maior_igual", "intervalo", "inverso"];
  const calcType = types[randInt(0, types.length)];
  const zOffsets = [-1.5, -1.0, -0.5, 0.5, 1.0, 1.5, 2.0];
  const xVal = mu + sigma * zOffsets[randInt(0, zOffsets.length)];
  const aOffsets = [0.5, 1.0, 1.5];
  const bOffsets = [0.5, 1.0, 1.5, 2.0];
  const aVal = mu - sigma * aOffsets[randInt(0, aOffsets.length)];
  const bVal = mu + sigma * bOffsets[randInt(0, bOffsets.length)];
  const probsList = [0.05, 0.1, 0.2, 0.8, 0.9, 0.95];
  const probPct = probsList[randInt(0, probsList.length)];
  const cauda = randInt(0, 2) === 1 ? "esquerda" : "direita";

  const spreadText = useVariance
    ? lang === "en"
      ? `variance ${fmtDecimal(variancia, lang)}`
      : lang === "es"
        ? `varianza ${fmtDecimal(variancia, lang)}`
        : `variância ${fmtDecimal(variancia, lang)}`
    : lang === "en"
      ? `standard deviation ${fmtDecimal(sigma, lang)}`
      : lang === "es"
        ? `desviación estándar ${fmtDecimal(sigma, lang)}`
        : `desvio padrão ${fmtDecimal(sigma, lang)}`;
  const muStr = fmtDecimal(mu, lang);

  let statement;
  if (calcType === "menor_igual" || calcType === "menor") {
    const xStr = fmtDecimal(xVal, lang);
    statement =
      lang === "en"
        ? `Suppose ${enMetric} follows a Normal distribution with mean ${muStr} and ${spreadText}. What is the probability that a randomly selected observation is at most ${xStr}?`
        : lang === "es"
          ? `Se sabe que ${esMetric} sigue una distribución Normal con media ${muStr} y ${spreadText}. ¿Cuál es la probabilidad de que un valor sea menor o igual a ${xStr}?`
          : `Sabe-se que ${ptMetric} segue distribuição Normal com média ${muStr} e ${spreadText}. Qual a probabilidade de um valor ser menor ou igual a ${xStr}?`;
  } else if (calcType === "maior_igual" || calcType === "maior") {
    const xStr = fmtDecimal(xVal, lang);
    statement =
      lang === "en"
        ? `Suppose ${enMetric} follows a Normal distribution with mean ${muStr} and ${spreadText}. What is the probability that a randomly selected observation exceeds ${xStr}?`
        : lang === "es"
          ? `Se sabe que ${esMetric} sigue una distribución Normal con media ${muStr} y ${spreadText}. ¿Cuál es la probabilidad de que un valor supere ${xStr}?`
          : `Sabe-se que ${ptMetric} segue distribuição Normal com média ${muStr} e ${spreadText}. Qual a probabilidade de um valor ser maior que ${xStr}?`;
  } else if (calcType === "intervalo") {
    const aStr = fmtDecimal(aVal, lang);
    const bStr = fmtDecimal(bVal, lang);
    statement =
      lang === "en"
        ? `Assume ${enMetric} follows a Normal distribution with mean ${muStr} and ${spreadText}. What is the probability of observing a value between ${aStr} and ${bStr}?`
        : lang === "es"
          ? `Considera que ${esMetric} sigue una distribución Normal con media ${muStr} y ${spreadText}. ¿Cuál es la probabilidad de observar un valor entre ${aStr} y ${bStr}?`
          : `Considere que ${ptMetric} segue distribuição Normal com média ${muStr} e ${spreadText}. Qual a probabilidade de observar um valor entre ${aStr} e ${bStr}?`;
  } else {
    const pctStr = fmtPct(probPct, lang);
    if (cauda === "direita") {
      statement =
        lang === "en"
          ? `Assume ${enMetric} follows a Normal distribution with mean ${muStr} and ${spreadText}. What minimum value is needed to be in the top ${pctStr}?`
          : lang === "es"
            ? `Considera que ${esMetric} sigue una distribución Normal con media ${muStr} y ${spreadText}. ¿Cuál es el valor mínimo para estar entre el ${pctStr} superior?`
            : `Considere que ${ptMetric} segue distribuição Normal com média ${muStr} e ${spreadText}. Qual o valor mínimo necessário para ficar entre os ${pctStr} maiores valores?`;
    } else {
      statement =
        lang === "en"
          ? `Assume ${enMetric} follows a Normal distribution with mean ${muStr} and ${spreadText}. Below what value do the lowest ${pctStr} of observations fall?`
          : lang === "es"
            ? `Considera que ${esMetric} sigue una distribución Normal con media ${muStr} y ${spreadText}. ¿Por debajo de qué valor queda el ${pctStr} inferior?`
            : `Considere que ${ptMetric} segue distribuição Normal com média ${muStr} e ${spreadText}. Abaixo de qual valor ficam os ${pctStr} menores resultados?`;
    }
  }

  const hint =
    lang === "en"
      ? `Normal distribution N(μ = ${muStr}, σ = ${fmtDecimal(sigma, lang)}). Standardize via Z = (x - μ) / σ${useVariance ? " (remember σ = √variance)" : ""}.`
      : lang === "es"
        ? `Distribución Normal N(μ = ${muStr}, σ = ${fmtDecimal(sigma, lang)}). Estandariza con Z = (x - μ) / σ${useVariance ? " (recuerda que σ = √varianza)" : ""}.`
        : `Distribuição Normal N(μ = ${muStr}, σ = ${fmtDecimal(sigma, lang)}). Padronize com Z = (x - μ) / σ${useVariance ? " (lembre que σ = √variância)" : ""}.`;

  return {
    calcType,
    inputs: createDefaultInputs({
      mu: String(mu),
      sigma: useVariance ? "" : String(sigma),
      variancia: useVariance ? String(variancia) : "",
      x: String(xVal),
      a: String(aVal),
      b: String(bVal),
      prob: String(probPct),
      cauda,
    }),
    statement,
    hint,
  };
}

function generateTlc(lang, randInt) {
  const scenarios = [
    [72.0, 12.0, ["peso (em kg) de pessoas", "weight (in kg) of passengers", "peso (en kg) de pasajeros"]],
    [50.0, 10.0, ["tempo de atendimento (em min)", "service time (in min)", "tiempo de atención (en min)"]],
    [250.0, 24.0, ["consumo diário (em L)", "daily consumption (in L)", "consumo diario (en L)"]],
  ];
  const [mu, sigma, [ptMetric, enMetric, esMetric]] = scenarios[randInt(0, scenarios.length)];
  const nChoices = [25, 36, 49, 64];
  const n = nChoices[randInt(0, nChoices.length)];
  const se = sigma / Math.sqrt(n);

  const valoresSaoSoma = randInt(0, 3) === 0;
  const types = ["menor_igual", "maior_igual", "intervalo"];
  const calcType = types[randInt(0, types.length)];
  const zPicks = [-1.5, -1.0, 0.5, 1.0, 1.5, 2.0];
  const zPick = zPicks[randInt(0, zPicks.length)];

  const meanCut = mu + zPick * se;
  const meanA = mu - se;
  const meanB = mu + se * 1.5;

  const targetCut = valoresSaoSoma ? meanCut * n : meanCut;
  const targetA = valoresSaoSoma ? meanA * n : meanA;
  const targetB = valoresSaoSoma ? meanB * n : meanB;

  const muStr = fmtDecimal(mu, lang);
  const sigStr = fmtDecimal(sigma, lang);
  const cutStr = fmtDecimal(targetCut, lang);
  const aStr = fmtDecimal(targetA, lang);
  const bStr = fmtDecimal(targetB, lang);

  let statement;
  if (valoresSaoSoma) {
    if (calcType === "menor_igual" || calcType === "menor") {
      statement =
        lang === "en"
          ? `The ${enMetric} has mean ${muStr} and standard deviation ${sigStr}. In a random sample of size ${n}, use the Central Limit Theorem to find the probability that the sample TOTAL is at most ${cutStr}.`
          : lang === "es"
            ? `El ${esMetric} tiene media ${muStr} y desviación estándar ${sigStr}. En una muestra aleatoria de ${n} elementos, usa el Teorema del Límite Central para calcular la probabilidad de que la SUMA total sea como máximo ${cutStr}.`
            : `O ${ptMetric} tem média ${muStr} e desvio padrão ${sigStr}. Em uma amostra aleatória de ${n} elementos, use o Teorema do Limite Central para calcular a probabilidade de a SOMA total ser no máximo ${cutStr}.`;
    } else if (calcType === "maior_igual" || calcType === "maior") {
      statement =
        lang === "en"
          ? `The ${enMetric} has mean ${muStr} and standard deviation ${sigStr}. In a random sample of size ${n}, use the Central Limit Theorem to find the probability that the sample TOTAL exceeds ${cutStr}.`
          : lang === "es"
            ? `El ${esMetric} tiene media ${muStr} y desviación estándar ${sigStr}. En una muestra aleatoria de ${n} elementos, usa el Teorema del Límite Central para calcular la probabilidad de que la SUMA total supere ${cutStr}.`
            : `O ${ptMetric} tem média ${muStr} e desvio padrão ${sigStr}. Em uma amostra aleatória de ${n} elementos, use o Teorema do Limite Central para calcular a probabilidade de a SOMA total ultrapassar ${cutStr}.`;
    } else {
      statement =
        lang === "en"
          ? `The ${enMetric} has mean ${muStr} and standard deviation ${sigStr}. For a sample of ${n} items, use the Central Limit Theorem to find the probability that the sample TOTAL falls between ${aStr} and ${bStr}.`
          : lang === "es"
            ? `El ${esMetric} tiene media ${muStr} y desviación estándar ${sigStr}. Para una muestra de ${n} elementos, usa el Teorema del Límite Central para calcular la probabilidad de que la SUMA total esté entre ${aStr} y ${bStr}.`
            : `O ${ptMetric} tem média ${muStr} e desvio padrão ${sigStr}. Para uma amostra de ${n} elementos, use o Teorema do Limite Central para calcular a probabilidade de a SOMA total ficar entre ${aStr} e ${bStr}.`;
    }
  } else {
    if (calcType === "menor_igual" || calcType === "menor") {
      statement =
        lang === "en"
          ? `The ${enMetric} has population mean ${muStr} and standard deviation ${sigStr}. Taking a random sample of ${n} items, what is the probability that the sample MEAN is at most ${cutStr}?`
          : lang === "es"
            ? `El ${esMetric} tiene media poblacional ${muStr} y desviación estándar ${sigStr}. Al tomar una muestra de ${n} elementos, ¿cuál es la probabilidad de que la MEDIA muestral sea como máximo ${cutStr}?`
            : `O ${ptMetric} tem média populacional ${muStr} e desvio padrão ${sigStr}. Coletando uma amostra de ${n} elementos, qual a probabilidade de a MÉDIA amostral ser no máximo ${cutStr}?`;
    } else if (calcType === "maior_igual" || calcType === "maior") {
      statement =
        lang === "en"
          ? `The ${enMetric} has population mean ${muStr} and standard deviation ${sigStr}. Taking a random sample of ${n} items, what is the probability that the sample MEAN exceeds ${cutStr}?`
          : lang === "es"
            ? `El ${esMetric} tiene media poblacional ${muStr} y desviación estándar ${sigStr}. Al tomar una muestra de ${n} elementos, ¿cuál es la probabilidad de que la MEDIA muestral supere ${cutStr}?`
            : `O ${ptMetric} tem média populacional ${muStr} e desvio padrão ${sigStr}. Coletando uma amostra de ${n} elementos, qual a probabilidade de a MÉDIA amostral ser maior que ${cutStr}?`;
    } else {
      statement =
        lang === "en"
          ? `The ${enMetric} has population mean ${muStr} and standard deviation ${sigStr}. For a random sample of ${n} items, what is the probability that the sample MEAN is between ${aStr} and ${bStr}?`
          : lang === "es"
            ? `El ${esMetric} tiene media poblacional ${muStr} y desviación estándar ${sigStr}. Para una muestra de ${n} elementos, ¿cuál es la probabilidad de que la MEDIA muestral esté entre ${aStr} y ${bStr}?`
            : `O ${ptMetric} tem média populacional ${muStr} e desvio padrão ${sigStr}. Para uma amostra de ${n} elementos, qual a probabilidade de a MÉDIA amostral ficar entre ${aStr} e ${bStr}?`;
    }
  }

  const hint =
    lang === "en"
      ? `Central Limit Theorem: X̄ ~ N(μ = ${muStr}, standard error = σ/√n = ${fmtDecimal(se, lang)})${valoresSaoSoma ? `. Since the given bound is a TOTAL, divide by n = ${n} to get x̄` : ""}.`
      : lang === "es"
        ? `Teorema del Límite Central: X̄ ~ N(μ = ${muStr}, error estándar = σ/√n = ${fmtDecimal(se, lang)})${valoresSaoSoma ? `. Como el dato es el TOTAL, divide por n = ${n} para obtener x̄` : ""}.`
        : `Teorema do Limite Central: X̄ ~ N(μ = ${muStr}, erro padrão = σ/√n = ${fmtDecimal(se, lang)})${valoresSaoSoma ? `. Como o valor dado é a SOMA, divida por n = ${n} para obter x̄` : ""}.`;

  return {
    calcType,
    inputs: createDefaultInputs({
      mu: String(mu),
      sigma: String(sigma),
      n: String(n),
      xbar: String(targetCut),
      a: String(targetA),
      b: String(targetB),
      valores_sao_soma: valoresSaoSoma,
    }),
    statement,
    hint,
  };
}

export function generateOfflineQuestion(
  topicKey = null,
  settings = createDefaultSettings(),
  randInt = defaultRng
) {
  const chosenDist =
    topicKey || DISTRIBUTIONS[randInt(0, DISTRIBUTIONS.length)].key;
  const lang = settings.language || "pt";

  let draft;
  switch (chosenDist) {
    case "binomial":
      draft = generateBinomial(lang, randInt);
      break;
    case "binomial_normal":
      draft = generateBinomialNormal(lang, randInt);
      break;
    case "poisson":
      draft = generatePoisson(lang, randInt);
      break;
    case "geometrica":
      draft = generateGeometric(lang, randInt);
      break;
    case "normal":
      draft = generateNormal(lang, randInt);
      break;
    case "tlc":
      draft = generateTlc(lang, randInt);
      break;
    default:
      throw new Error(`Unknown topic: ${chosenDist}`);
  }

  const result = calcular(chosenDist, draft.calcType, draft.inputs, settings);
  if (result.mainNumericValue === null || result.mainNumericValue === undefined) {
    throw new Error("Calculated result had no numeric value.");
  }

  return {
    id: uid(),
    source: "offline",
    topic: chosenDist,
    calculationType: draft.calcType,
    inputs: draft.inputs,
    statement: draft.statement,
    hint: draft.hint,
    result,
    expectedValue: result.mainNumericValue,
    isProbabilityAnswer: draft.calcType !== "inverso",
  };
}

function invalidFormatMessage(isProbability, lang) {
  if (isProbability) {
    return lang === "en"
      ? "Enter a valid number (e.g., 0.1719, 17.19%, or 1/6)."
      : lang === "es"
        ? "Ingresa un número válido (ej.: 0,1719, 17,19% o 1/6)."
        : "Digite um número válido (ex.: 0,1719, 17,19% ou 1/6).";
  }
  return lang === "en"
    ? "Enter a valid numeric value (e.g., 124.67)."
    : lang === "es"
      ? "Ingresa un valor numérico válido (ej.: 124,67)."
      : "Digite um valor numérico válido (ex.: 124,67).";
}

function matchesExpected(candidate, expected, isProbability, settings) {
  const tol = isProbability
    ? expected < 0.01
      ? Math.max(0.00015, expected * 0.05)
      : Math.max(0.0025, expected * 0.015)
    : Math.max(0.05, Math.abs(expected) * 0.01);

  if (Math.abs(candidate - expected) <= tol) return true;

  const displayedNum = Number(
    formatValue(expected, settings, 4).replace(",", ".")
  );
  if (Number.isFinite(displayedNum) && Math.abs(candidate - displayedNum) <= 1e-9) {
    return true;
  }

  if (isProbability) {
    const displayedPct = Number(
      formatPercent(expected, settings).replace("%", "").trim().replace(",", ".")
    );
    if (
      Number.isFinite(displayedPct) &&
      Math.abs(candidate - displayedPct / 100.0) <= 1e-9
    ) {
      return true;
    }
  }
  return false;
}

function formatExpectedSummary(question, settings) {
  const dec = formatDisplay(question.expectedValue, settings, 4);
  if (question.isProbabilityAnswer) {
    const pct = formatPercent(question.expectedValue, settings);
    return `${dec} (${pct})`;
  }
  return dec;
}

export function evaluateAnswer(rawInput, question, settings = createDefaultSettings()) {
  const lang = settings.language || "pt";
  const trimmed = String(rawInput ?? "").trim();
  if (!trimmed) {
    return {
      status: "invalid_format",
      userNumericValue: null,
      interpretedAsPercent: false,
      feedbackMessage: invalidFormatMessage(question.isProbabilityAnswer, lang),
    };
  }

  const normalized = trimmed.replace(/\s+/g, "").replace(",", ".");
  const hasPercent = normalized.endsWith("%");
  if (hasPercent && !question.isProbabilityAnswer) {
    return {
      status: "invalid_format",
      userNumericValue: null,
      interpretedAsPercent: false,
      feedbackMessage:
        lang === "en"
          ? "This question asks for the variable's value (not a percentage). Remove the % sign."
          : lang === "es"
            ? "Esta pregunta pide el valor de la variable (no un porcentaje). Quita el símbolo %."
            : "Esta questão pede o valor da variável (não uma porcentagem). Remova o símbolo %.",
    };
  }

  let parsed = null;
  try {
    const fieldName = question.isProbabilityAnswer ? "prob" : "x";
    parsed = converterNumero(trimmed, fieldName, lang);
  } catch {
    parsed = null;
  }

  if (parsed === null || !Number.isFinite(parsed)) {
    return {
      status: "invalid_format",
      userNumericValue: null,
      interpretedAsPercent: false,
      feedbackMessage: invalidFormatMessage(question.isProbabilityAnswer, lang),
    };
  }

  const expected = question.expectedValue;

  if (question.isProbabilityAnswer) {
    if (!hasPercent && parsed > 1.0 && parsed <= 100.0) {
      const asPct = parsed / 100.0;
      const expectedDisplay = formatExpectedSummary(question, settings);
      if (matchesExpected(asPct, expected, true, settings)) {
        return {
          status: "correct",
          userNumericValue: asPct,
          interpretedAsPercent: true,
          feedbackMessage:
            lang === "en"
              ? `Correct! We interpreted ${trimmed} as a percentage (${expectedDisplay}).`
              : lang === "es"
                ? `¡Correcto! Interpretamos ${trimmed} como porcentaje (${expectedDisplay}).`
                : `Correto! Interpretamos ${trimmed} como porcentagem (${expectedDisplay}).`,
        };
      }
      return {
        status: "incorrect",
        userNumericValue: asPct,
        interpretedAsPercent: true,
        feedbackMessage:
          lang === "en"
            ? `Incorrect answer. You entered ${trimmed}% (${formatDisplay(asPct, settings)}), while the expected result is ${expectedDisplay}.`
            : lang === "es"
              ? `Respuesta incorrecta. Ingresaste ${trimmed}% (${formatDisplay(asPct, settings)}), pero el resultado esperado es ${expectedDisplay}.`
              : `Resposta incorreta. Você informou ${trimmed}% (${formatDisplay(asPct, settings)}), mas o resultado esperado é ${expectedDisplay}.`,
      };
    }

    if (parsed < 0.0 || parsed > 1.0) {
      return {
        status: "invalid_format",
        userNumericValue: null,
        interpretedAsPercent: false,
        feedbackMessage:
          lang === "en"
            ? "Probabilities must be between 0 and 1 (or 0% and 100%). Check your input."
            : lang === "es"
              ? "Las probabilidades están entre 0 y 1 (o 0% y 100%). Revisa el valor ingresado."
              : "Probabilidades ficam entre 0 e 1 (ou 0% e 100%). Confira o valor digitado.",
      };
    }

    const expectedDisplay = formatExpectedSummary(question, settings);
    if (matchesExpected(parsed, expected, true, settings)) {
      return {
        status: "correct",
        userNumericValue: parsed,
        interpretedAsPercent: false,
        feedbackMessage:
          lang === "en"
            ? `Correct answer! Exact value: ${expectedDisplay}.`
            : lang === "es"
              ? `¡Respuesta correcta! Valor exacto: ${expectedDisplay}.`
              : `Resposta correta! Valor exato: ${expectedDisplay}.`,
      };
    }

    return {
      status: "incorrect",
      userNumericValue: parsed,
      interpretedAsPercent: false,
      feedbackMessage:
        lang === "en"
          ? `Incorrect answer. The correct result is ${expectedDisplay}. See the step-by-step solution below:`
          : lang === "es"
            ? `Respuesta incorrecta. El resultado correcto es ${expectedDisplay}. Mira el paso a paso abajo:`
            : `Resposta incorreta. O resultado correto é ${expectedDisplay}. Veja o passo a passo abaixo:`,
    };
  }

  const expectedDisplay = formatExpectedSummary(question, settings);
  if (matchesExpected(parsed, expected, false, settings)) {
    return {
      status: "correct",
      userNumericValue: parsed,
      interpretedAsPercent: false,
      feedbackMessage:
        lang === "en"
          ? `Correct answer! Expected value: ${expectedDisplay}.`
          : lang === "es"
            ? `¡Respuesta correcta! Valor esperado: ${expectedDisplay}.`
            : `Resposta correta! Valor esperado: ${expectedDisplay}.`,
    };
  }

  return {
    status: "incorrect",
    userNumericValue: parsed,
    interpretedAsPercent: false,
    feedbackMessage:
      lang === "en"
        ? `Incorrect answer. The expected value is ${expectedDisplay}. See the step-by-step solution below:`
        : lang === "es"
          ? `Respuesta incorrecta. El valor esperado es ${expectedDisplay}. Mira el paso a paso abajo:`
          : `Resposta incorreta. O valor esperado é ${expectedDisplay}. Veja o passo a passo abaixo:`,
  };
}
