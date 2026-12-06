import {
  binomialPmf,
  combExactString,
  factorialExactString,
  lgamma,
  normalInvCdf,
  normalMaior,
  normalMenor,
  poissonPmf,
} from "./mathFunctions.mjs";
import { DISTRIBUTION_MAP, createDefaultSettings } from "./models.mjs";
import { formatPercent, formatValue } from "./numberFormatter.mjs";
import { stringsFor } from "./strings.mjs";

export const MAXIMO = 1_000_000;

export class CalculationError extends Error {
  constructor(message) {
    super(message);
    this.name = "CalculationError";
  }
}

function exigir(condicao, mensagem) {
  if (!condicao) throw new CalculationError(mensagem);
}

function inteiro(valor, nome, lang) {
  const msgInt =
    lang === "en"
      ? `${nome} must be an integer.`
      : lang === "es"
        ? `${nome} debe ser un número entero.`
        : `${nome} deve ser um número inteiro.`;
  const msgLim =
    lang === "en"
      ? `${nome} is out of integer bounds.`
      : lang === "es"
        ? `${nome} está fuera de los límites enteros.`
        : `${nome} está fora dos limites inteiros.`;
  exigir(Number.isFinite(valor) && valor % 1 === 0, msgInt);
  exigir(valor >= -2147483648 && valor <= 2147483647, msgLim);
  return Math.trunc(valor);
}

function parseStrictFloat(text) {
  if (!text) return Number.NaN;
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) {
    return Number.NaN;
  }
  return Number(text);
}

export function converterNumero(valor, nome, lang = "pt") {
  if (valor === null || valor === undefined || String(valor).trim() === "") {
    return null;
  }
  let texto = String(valor).trim().replace(/,/g, ".");
  const percentual = texto.endsWith("%");
  const msgPct =
    lang === "en"
      ? `Do not use % in field ${nome}.`
      : lang === "es"
        ? `No uses % en el campo ${nome}.`
        : `Não use % no campo ${nome}.`;
  exigir(!percentual || nome === "p" || nome === "prob", msgPct);

  if (percentual) {
    texto = texto.slice(0, -1).trim();
  }

  let numero;
  if (texto.includes("/")) {
    const idx = texto.indexOf("/");
    const left = texto.slice(0, idx).trim();
    const right = texto.slice(idx + 1).trim();
    const numVal = parseStrictFloat(left);
    const denVal = parseStrictFloat(right);
    if (Number.isNaN(numVal) || Number.isNaN(denVal)) {
      const msgInv =
        lang === "en"
          ? `Invalid value in field ${nome}: ${valor}`
          : lang === "es"
            ? `Valor inválido en el campo ${nome}: ${valor}`
            : `Valor inválido no campo ${nome}: ${valor}`;
      throw new CalculationError(msgInv);
    }
    const msgDiv =
      lang === "en"
        ? `Division by zero in field ${nome}.`
        : lang === "es"
          ? `División por cero en el campo ${nome}.`
          : `Divisão por zero no campo ${nome}.`;
    exigir(denVal !== 0, msgDiv);
    numero = numVal / denVal;
  } else {
    numero = parseStrictFloat(texto);
    if (Number.isNaN(numero)) {
      const msgInv =
        lang === "en"
          ? `Invalid value in field ${nome}: ${valor}`
          : lang === "es"
            ? `Valor inválido en el campo ${nome}: ${valor}`
            : `Valor inválido no campo ${nome}: ${valor}`;
      throw new CalculationError(msgInv);
    }
  }

  const msgRange =
    lang === "en"
      ? `Value out of range in field ${nome}.`
      : lang === "es"
        ? `Valor fuera de límite en el campo ${nome}.`
        : `Valor fora do limite no campo ${nome}.`;
  exigir(Number.isFinite(numero) && Math.abs(numero) <= 1e12, msgRange);
  return percentual ? numero / 100.0 : numero;
}

export function num(x, settings = createDefaultSettings()) {
  return formatValue(x, settings, 6, true);
}

export function formatG(x) {
  const clean = x === 0 ? 0 : x;
  if (clean !== 0 && (Math.abs(clean) < 1e-4 || Math.abs(clean) >= 1e6)) {
    return Number(clean.toPrecision(4)).toString();
  }
  const rounded = Number(clean.toFixed(6));
  if (rounded === 0) return "0";
  return String(rounded);
}

export function formatDisplay(x, settings = createDefaultSettings(), defaultDecimals = 4) {
  return formatValue(x, settings, defaultDecimals, false);
}

function par(x, settings) {
  const formatted = num(x, settings);
  return x < 0 ? `(${formatted})` : formatted;
}

function deLog(lnVal, settings) {
  const dec = lnVal / Math.LN10;
  if (dec >= -4.0 && dec < 12.0) {
    return num(Math.exp(lnVal), settings);
  }
  const expoente = Math.floor(dec);
  const mantissa = Math.pow(10.0, dec - expoente);
  return `${mantissa.toFixed(5)}×10^${expoente}`;
}

function clamp01(v) {
  return Math.min(1.0, Math.max(0.0, v));
}

export function somar(pmf, inicioOriginal, fim, media, desvio) {
  const lowerCut = Math.trunc(media - 40.0 * desvio - 50.0);
  const inicio = Math.max(inicioOriginal, 0, lowerCut);
  let sum = 0.0;
  let c = 0.0;
  let k = inicio;
  while (fim === null || fim === undefined || k <= fim) {
    const termo = pmf(k);
    const y = termo - c;
    const t = sum + y;
    c = t - sum - y;
    sum = t;
    if (k > media && termo <= sum * 1e-17) {
      break;
    }
    k++;
  }
  return Math.min(sum, 1.0);
}

function buildBinomialNormalCheck(n, p) {
  const q = 1.0 - p;
  const np = n * p;
  const nq = n * q;
  const npq = np * q;
  const npOk = np >= 5.0;
  const nqOk = nq >= 5.0;
  const isPossible = npOk && nqOk;
  const isStrictOk = np >= 10.0 && nq >= 10.0;
  const poissonTip = !isPossible && p <= 0.1 && n >= 20;
  return { n, p, q, np, nq, npq, npOk, nqOk, isPossible, isStrictOk, poissonTip };
}

export function evaluateBinomialNormalPossibility(nInput, pInput, lang = "pt") {
  let nRaw;
  try {
    nRaw = converterNumero(nInput, "n", lang);
  } catch {
    return null;
  }
  if (nRaw === null || !Number.isFinite(nRaw) || nRaw % 1 !== 0 || nRaw < 1 || nRaw > MAXIMO) {
    return null;
  }
  const n = Math.trunc(nRaw);

  let p;
  try {
    p = converterNumero(pInput, "p", lang);
  } catch {
    return null;
  }
  if (p === null || !Number.isFinite(p) || p <= 0.0 || p >= 1.0) {
    return null;
  }
  return buildBinomialNormalCheck(n, p);
}

function normalBetween(low, high, mu, sigma) {
  if (high <= low) return 0.0;
  const raw =
    low > mu
      ? normalMaior(low, mu, sigma) - normalMaior(high, mu, sigma)
      : normalMenor(high, mu, sigma) - normalMenor(low, mu, sigma);
  return clamp01(raw);
}

function funcoesDiscretas(distKey, nParam, pParam, lamParam) {
  if (distKey === "geometrica") {
    const p = pParam;
    const maiorQue = (k) => {
      if (k <= 0) return 1.0;
      return p === 1.0 ? 0.0 : Math.exp(k * Math.log1p(-p));
    };
    const pmf = (k) => (k >= 1 ? maiorQue(k - 1) * p : 0.0);
    const prob = (inicio, fim) => {
      if (fim === null || fim === undefined) return maiorQue(inicio - 1);
      if (fim < inicio) return 0.0;
      return maiorQue(inicio - 1) - maiorQue(fim);
    };
    return { pmf, prob, media: 1.0 / p, desvio: Math.sqrt(1.0 - p) / p };
  }

  if (distKey === "binomial") {
    const n = nParam;
    const p = pParam;
    const media = n * p;
    const desvio = Math.sqrt(n * p * (1.0 - p));
    const pmf = (k) => binomialPmf(k, n, p);
    const prob = (inicio, fim) => {
      const fimEfetivo = fim === null || fim === undefined ? n : Math.min(fim, n);
      return fimEfetivo < inicio ? 0.0 : somar(pmf, inicio, fimEfetivo, media, desvio);
    };
    return { pmf, prob, media, desvio };
  }

  if (distKey === "poisson") {
    const lam = lamParam;
    const media = lam;
    const desvio = Math.sqrt(lam);
    const pmf = (k) => poissonPmf(k, lam);
    const prob = (inicio, fim) => {
      if (fim !== null && fim !== undefined && fim < inicio) return 0.0;
      return somar(pmf, inicio, fim, media, desvio);
    };
    return { pmf, prob, media, desvio };
  }

  throw new Error("Not discrete");
}

function buildDiscreteChart(pmf, minimo, maximo, media, desvio, ini, fim) {
  const span = Math.max(8, Math.trunc(3.5 * desvio) + 2);
  let start = Math.max(minimo, Math.floor(media) - span);
  let end = Math.floor(media) + span;
  if (maximo !== null) {
    end = Math.min(end, maximo);
  }
  if (end - start > 34) {
    start = Math.max(minimo, Math.floor(media) - 16);
    end = maximo !== null ? Math.min(maximo, start + 32) : start + 32;
  }
  const upperBound = maximo ?? MAXIMO;
  if (ini >= minimo && ini <= upperBound && ini < start && start - ini <= 15) {
    start = ini;
  }
  if (fim !== null && fim >= minimo && fim <= upperBound && fim > end && fim - end <= 15) {
    end = fim;
  }
  if (end < start) end = start;
  const bars = [];
  for (let k = start; k <= end; k++) {
    bars.push({
      k,
      probability: pmf(k),
      isHighlighted: k >= ini && (fim === null || fim === undefined || k <= fim),
    });
  }
  return { kind: "discrete", bars, mean: media };
}

function passosDiscretos(distKey, nParam, pParam, lamParam, ini, fim, valor, prob, settings) {
  const lang = settings.language;

  if (distKey !== "poisson") {
    const p = pParam;
    const q = 1.0 - p;
    if (p === 0.0 || p === 1.0) {
      const title = lang === "en" ? "Calculation" : "Cálculo";
      const line =
        lang === "en"
          ? `Since p = ${num(p, settings)}, every trial outcome is certain, so the probability is ${num(valor, settings)}.`
          : lang === "es"
            ? `Como p = ${num(p, settings)}, el resultado de cada intento es seguro, por lo que la probabilidad es ${num(valor, settings)}.`
            : `Como p = ${num(p, settings)}, o resultado de cada tentativa é certo, então a probabilidade é ${num(valor, settings)}.`;
      return [[title, [line]]];
    }

    if (distKey === "geometrica") {
      const failChance =
        lang === "en"
          ? "failure probability"
          : lang === "es"
            ? "probabilidad de fracaso"
            : "chance de fracasso";
      const base = [`q = 1 - p = 1 - ${num(p, settings)} = ${num(q, settings)} (${failChance}).`];
      const pot = (e) => deLog(e * Math.log(q), settings);
      let conta;
      if (fim !== null && fim < ini) {
        conta = [
          lang === "en"
            ? "No possible value satisfies the condition, so the probability is 0."
            : lang === "es"
              ? "Ningún valor posible cumple la condición, por lo que la probabilidad es 0."
              : "Nenhum valor possível atende à condição, logo a probabilidade é 0.",
        ];
      } else if (ini === fim) {
        conta = [
          "P(X = k) = q^(k-1) × p",
          lang === "en"
            ? "(k-1) failures in a row followed by 1 success."
            : lang === "es"
              ? "Son (k-1) fracasos seguidos y luego 1 éxito."
              : "São (k-1) fracassos seguidos e depois 1 sucesso.",
          `= ${num(q, settings)}^${ini - 1} × ${num(p, settings)}`,
          `= ${pot(ini - 1)} × ${num(p, settings)} = ${num(valor, settings)}`,
        ];
      } else if (fim === null) {
        conta = [
          `P(X ≥ ${ini}) = q^(${ini}-1)`,
          lang === "en"
            ? `The first ${ini - 1} trials must fail.`
            : lang === "es"
              ? `Basta que los primeros ${ini - 1} intentos fracasen.`
              : `Basta que as ${ini - 1} primeiras tentativas fracassem.`,
          `= ${num(q, settings)}^${ini - 1} = ${num(valor, settings)}`,
        ];
      } else if (ini === 1) {
        conta = [
          `P(X ≤ ${fim}) = 1 - q^${fim}`,
          lang === "en"
            ? `Complement of failing in all first ${fim} trials.`
            : lang === "es"
              ? `Es lo contrario de fracasar en los primeros ${fim} intentos.`
              : `É o contrário de fracassar nas ${fim} primeiras tentativas.`,
          `= 1 - ${num(q, settings)}^${fim} = 1 - ${pot(fim)} = ${num(valor, settings)}`,
        ];
      } else {
        conta = [
          `P(${ini} ≤ X ≤ ${fim}) = q^(${ini}-1) - q^${fim}`,
          `= ${pot(ini - 1)} - ${pot(fim)} = ${num(valor, settings)}`,
        ];
      }
      const title =
        lang === "en"
          ? "Formula & substitution"
          : lang === "es"
            ? "Fórmula y sustitución"
            : "Fórmula e substituição";
      return [[title, [...base, ...conta]]];
    }
  }

  const teto = distKey === "binomial" ? nParam : null;
  const fimEfetivo = teto !== null ? (fim === null ? teto : Math.min(fim, teto)) : fim;

  if (fimEfetivo !== null && fimEfetivo < ini) {
    const title = lang === "en" ? "Calculation" : "Cálculo";
    const line =
      lang === "en"
        ? "No possible value satisfies the condition, so the probability is 0."
        : lang === "es"
          ? "Ningún valor posible cumple la condición, por lo que la probabilidad es 0."
          : "Nenhum valor possível atende à condição, logo a probabilidade é 0.";
    return [[title, [line]]];
  }

  let formula;
  let termo;
  let singlePmf;

  if (distKey === "binomial") {
    const n = nParam;
    const p = pParam;
    const q = 1.0 - p;
    formula =
      lang === "en"
        ? [
            "P(X = x) = C(n, x) × p^x × q^(n-x)",
            "C(n, x) = n! / (x! × (n-x)!) counts how many orders the x successes can occur in.",
            "p^x = probability of x successes; q^(n-x) = probability of remaining failures.",
            `q = 1 - p = 1 - ${num(p, settings)} = ${num(q, settings)}`,
          ]
        : lang === "es"
          ? [
              "P(X = x) = C(n, x) × p^x × q^(n-x)",
              "C(n, x) = n! / (x! × (n-x)!) cuenta en cuántos ÓRDENES pueden aparecer los x éxitos.",
              "p^x = probabilidad de los x éxitos; q^(n-x) = probabilidad de los fracasos restantes.",
              `q = 1 - p = 1 - ${num(p, settings)} = ${num(q, settings)}`,
            ]
          : [
              "P(X = x) = C(n, x) × p^x × q^(n-x)",
              "C(n, x) = n! / (x! × (n-x)!) conta de quantas ORDENS os x sucessos podem aparecer.",
              "p^x = chance dos x sucessos; q^(n-x) = chance dos fracassos restantes.",
              `q = 1 - p = 1 - ${num(p, settings)} = ${num(q, settings)}`,
            ];
    singlePmf = (x) => binomialPmf(x, n, p);
    termo = (x) => {
      const lnC = lgamma(n + 1.0) - lgamma(x + 1.0) - lgamma(n - x + 1.0);
      const c = n <= 50 ? combExactString(n, x) : deLog(lnC, settings);
      return [
        `P(X = ${x}) = C(${n},${x}) × ${num(p, settings)}^${x} × ${num(q, settings)}^${n - x}`,
        `   = ${c} × ${deLog(x * Math.log(p), settings)} × ${deLog((n - x) * Math.log(q), settings)} = ${num(singlePmf(x), settings)}`,
      ];
    };
  } else {
    const lam = lamParam;
    formula =
      lang === "en"
        ? [
            "P(X = x) = (e^(-λ) × λ^x) / x!",
            "e ≈ 2.71828 (Euler's number); x! = x × (x-1) × ... × 1; 0! = 1.",
            `e^(-λ) = e^(-${num(lam, settings)}) = ${deLog(-lam, settings)}`,
          ]
        : lang === "es"
          ? [
              "P(X = x) = (e^(-λ) × λ^x) / x!",
              "e ≈ 2.71828 (constante matemática); x! = x × (x-1) × ... × 1; 0! = 1.",
              `e^(-λ) = e^(-${num(lam, settings)}) = ${deLog(-lam, settings)}`,
            ]
          : [
              "P(X = x) = (e^(-λ) × λ^x) / x!",
              "e ≈ 2.71828 (constante matemática); x! = x × (x-1) × ... × 1; 0! = 1.",
              `e^(-λ) = e^(-${num(lam, settings)}) = ${deLog(-lam, settings)}`,
            ];
    singlePmf = (x) => poissonPmf(x, lam);
    termo = (x) => {
      const fatorial =
        x <= 14 ? factorialExactString(x) : deLog(lgamma(x + 1.0), settings);
      return [
        `P(X = ${x}) = (e^(-${num(lam, settings)}) × ${num(lam, settings)}^${x}) / ${x}!`,
        `   = (${deLog(-lam, settings)} × ${deLog(x * Math.log(lam), settings)}) / ${fatorial} = ${num(singlePmf(x), settings)}`,
      ];
    };
  }

  const direto =
    fimEfetivo === null ? Number.MAX_SAFE_INTEGER : fimEfetivo - ini + 1;
  const fora = [];
  if (ini > 0) fora.push([0, ini - 1]);
  if (teto !== null && fimEfetivo !== null && fimEfetivo + 1 <= teto) {
    fora.push([fimEfetivo + 1, teto]);
  }
  const complemento =
    teto === null && fimEfetivo !== null
      ? Number.MAX_SAFE_INTEGER
      : fora.reduce((acc, [s, e]) => acc + (e - s + 1), 0);
  const usaComplemento = complemento < direto;
  const faixas = usaComplemento
    ? fora.filter(([s, e]) => s <= e)
    : [[ini, fimEfetivo]];
  const total = faixas.reduce((acc, [s, e]) => acc + (e - s + 1), 0);

  if (usaComplemento && total === 0) {
    const title = lang === "en" ? "Calculation" : "Cálculo";
    const line =
      lang === "en"
        ? "The condition includes ALL possible values: probability = 1."
        : lang === "es"
          ? "La condición incluye TODOS los valores posibles: probabilidad = 1."
          : "A condição inclui TODOS os valores possíveis: probabilidade = 1.";
    return [[title, [line]]];
  }

  let estrategia;
  if (usaComplemento) {
    if (lang === "en") {
      estrategia = [
        "We use the COMPLEMENT: total probability sums to 1, so it is shorter to compute what we do NOT want and subtract from 1.",
        `Excluded values: ${faixas.map(([s, e]) => `${s} to ${e}`).join(" and ")}.`,
      ];
    } else if (lang === "es") {
      estrategia = [
        "Usamos el COMPLEMENTO: la suma de todas las probabilidades es 1, así que es más corto calcular lo que NO queremos y restarlo de 1.",
        `Valores que NO queremos: ${faixas.map(([s, e]) => `${s} hasta ${e}`).join(" y ")}.`,
      ];
    } else {
      estrategia = [
        "Usamos o COMPLEMENTO: a soma de todas as probabilidades é 1, então é mais curto calcular o que NÃO queremos e subtrair de 1.",
        `Valores que NÃO queremos: ${faixas.map(([s, e]) => `${s} até ${e}`).join(" e ")}.`,
      ];
    }
  } else if (ini !== fimEfetivo) {
    estrategia = [
      lang === "en"
        ? `We sum P(X = x) for x from ${ini} to ${fimEfetivo}.`
        : lang === "es"
          ? `Sumamos P(X = x) para x de ${ini} hasta ${fimEfetivo}.`
          : `Somamos P(X = x) para x de ${ini} até ${fimEfetivo}.`,
    ];
  } else {
    estrategia = [
      lang === "en"
        ? `We want a single value: x = ${ini}.`
        : lang === "es"
          ? `Queremos un único valor: x = ${ini}.`
          : `Queremos um único valor: x = ${ini}.`,
    ];
  }

  const contas = [];
  if (total <= 12) {
    for (const [s, e] of faixas) {
      for (let x = s; x <= e; x++) {
        contas.push(...termo(x));
      }
    }
  } else {
    const firstStart = faixas[0][0];
    const lastEnd = faixas[faixas.length - 1][1];
    const xs = [firstStart, firstStart + 1, firstStart + 2].filter((x) => x <= lastEnd);
    for (const x of xs) {
      contas.push(...termo(x));
    }
    contas.push(
      lang === "en"
        ? `... (${total} terms total; the remaining terms use the same formula changing only x) ...`
        : lang === "es"
          ? `... (son ${total} términos; los demás usan la misma fórmula cambiando solo x) ...`
          : `... (são ${total} termos; os demais usam a mesma fórmula, trocando só o x) ...`
    );
    contas.push(...termo(lastEnd));
  }

  const soma = Math.min(
    faixas.reduce((acc, [s, e]) => acc + prob(s, e), 0.0),
    1.0
  );
  if (total > 1) {
    let parcelas;
    if (total <= 12) {
      const vals = [];
      for (const [s, e] of faixas) {
        for (let x = s; x <= e; x++) vals.push(num(singlePmf(x), settings));
      }
      parcelas = vals.join(" + ");
    } else {
      parcelas =
        lang === "en"
          ? "(all terms)"
          : lang === "es"
            ? "(todos los términos)"
            : "(todos os termos)";
    }
    const sumWord = lang === "en" ? "Sum" : lang === "es" ? "Suma" : "Soma";
    contas.push(`${sumWord} = ${parcelas} = ${num(soma, settings)}`);
  }
  if (usaComplemento) {
    const ansWord =
      lang === "en" ? "Answer" : lang === "es" ? "Respuesta" : "Resposta";
    contas.push(`${ansWord} = 1 - ${num(soma, settings)} = ${num(valor, settings)}`);
  }

  const [tFormula, tStrat, tSubs] =
    lang === "en"
      ? ["Formula", "Strategy", "Substituting numbers"]
      : lang === "es"
        ? ["Fórmula", "Estrategia", "Sustituyendo los números"]
        : ["Fórmula", "Estratégia", "Substituindo os números"];

  return [
    [tFormula, formula],
    [tStrat, estrategia],
    [tSubs, contas],
  ];
}

function passosNormais(s, mu, desvio, nomeDesvio, tipo, pontos, valor, settings) {
  const lang = settings.language;
  const passos = [];
  const zs = [];
  const valWord = lang === "en" ? "value" : "valor";
  const contas = [
    `Z = (${valWord} - μ) / ${nomeDesvio}`,
    lang === "en"
      ? "Z tells how many standard deviations the value is above (+) or below (-) the mean, letting us use the standard Normal (mean 0, std 1)."
      : lang === "es"
        ? "Z indica cuántas desviaciones está el valor por encima (+) o por debajo (-) de la media. Así usamos la Normal estándar (media 0, desv. 1)."
        : "O Z diz a quantos desvios o valor está acima (+) ou abaixo (-) da média. Assim usamos a Normal padrão (média 0, desvio 1).",
  ];
  for (const x of pontos) {
    const z = (x - mu) / desvio;
    zs.push(z);
    contas.push(
      `Z = (${num(x, settings)} - ${par(mu, settings)}) / ${num(desvio, settings)} = ${num(x - mu, settings)} / ${num(desvio, settings)} = ${formatDisplay(z, settings)}`
    );
  }
  const tZ =
    lang === "en"
      ? "Standardization (Z-score)"
      : lang === "es"
        ? "Estandarización (cálculo de Z)"
        : "Padronização (cálculo do Z)";
  passos.push([tZ, contas]);

  const fi = (z) => normalMenor(z, 0.0, 1.0);
  const area =
    lang === "en"
      ? [
          "Φ(z) is the area to the LEFT of z under the curve (what the cumulative Z-table reports).",
          "The total area equals 1.",
        ]
      : lang === "es"
        ? [
            "Φ(z) es el área a la IZQUIERDA de z bajo la curva (lo que muestra la tabla Z acumulada).",
            "El área total vale 1.",
          ]
        : [
            "Φ(z) é a área à ESQUERDA de z na curva (o que a tabela Z acumulada informa).",
            "A área total vale 1.",
          ];

  for (const z of zs) {
    area.push(`Φ(${formatDisplay(z, settings)}) = ${formatDisplay(fi(z), settings)}`);
  }

  const tabela = zs.map((it) => Math.round(it * 100.0) / 100.0);
  let pelaTabela;
  if (tipo === "intervalo") {
    area.push(
      lang === "en"
        ? `P(a ≤ ${s} ≤ b) = Φ(Zb) - Φ(Za): area up to b minus area up to a.`
        : lang === "es"
          ? `P(a ≤ ${s} ≤ b) = Φ(Zb) - Φ(Za): área hasta b menos el área hasta a.`
          : `P(a ≤ ${s} ≤ b) = Φ(Zb) - Φ(Za): área até b menos a área até a.`
    );
    area.push(
      `= ${formatDisplay(fi(zs[1]), settings)} - ${formatDisplay(fi(zs[0]), settings)} → ${formatDisplay(valor, settings)}`
    );
    pelaTabela = fi(tabela[1]) - fi(tabela[0]);
  } else if (tipo === "maior" || tipo === "maior_igual") {
    area.push(
      lang === "en"
        ? `We want the RIGHT-tail area: P(${s} ≥ x) = 1 - Φ(Z).`
        : lang === "es"
          ? `Queremos el área a la DERECHA: P(${s} ≥ x) = 1 - Φ(Z).`
          : `Queremos a área à DIREITA: P(${s} ≥ x) = 1 - Φ(Z).`
    );
    area.push(`= 1 - ${formatDisplay(fi(zs[0]), settings)} → ${formatDisplay(valor, settings)}`);
    pelaTabela = 1.0 - fi(tabela[0]);
  } else {
    area.push(
      lang === "en"
        ? `We want the left-tail area: P(${s} ≤ x) = Φ(Z) → ${formatDisplay(valor, settings)}`
        : lang === "es"
          ? `Queremos el área a la izquierda: P(${s} ≤ x) = Φ(Z) → ${formatDisplay(valor, settings)}`
          : `Queremos a área à esquerda: P(${s} ≤ x) = Φ(Z) → ${formatDisplay(valor, settings)}`
    );
    pelaTabela = fi(tabela[0]);
  }

  area.push(
    lang === "en"
      ? "For continuous variables, the probability of an exact point is 0, so < and ≤ (or > and ≥) give the same result."
      : lang === "es"
        ? "En variable continua, la probabilidad de un valor exacto es 0, por lo que < y ≤ (o > y ≥) dan el mismo resultado."
        : "Em variável contínua, a chance de um valor exato é 0, então < e ≤ (ou > e ≥) dão o mesmo resultado."
  );

  const tArea =
    lang === "en"
      ? "Area under the curve"
      : lang === "es"
        ? "Área bajo la curva"
        : "Área sob a curva";
  passos.push([tArea, area]);

  const tTable =
    lang === "en"
      ? "Checking with Z-table"
      : lang === "es"
        ? "Verificando en la tabla Z"
        : "Conferindo na tabela Z";
  const zTableStr = tabela.map((z) => z.toFixed(2)).join(", ");
  const tableLines =
    lang === "en"
      ? [
          `Standard Z-table uses 2 decimals: ${zTableStr}`,
          `Z-table result ≈ ${formatDisplay(pelaTabela, settings)} (exact unrounded Z gives ${formatDisplay(valor, settings)}).`,
          "If Z is negative and your table only lists positive values: Φ(-z) = 1 - Φ(z).",
        ]
      : lang === "es"
        ? [
            `La tabla usa Z con 2 decimales: ${zTableStr}`,
            `Resultado por tabla ≈ ${formatDisplay(pelaTabela, settings)} (sin redondear Z se obtiene ${formatDisplay(valor, settings)}).`,
            "Si Z es negativo y tu tabla solo tiene positivos: Φ(-z) = 1 - Φ(z).",
          ]
        : [
            `A tabela usa Z com 2 casas: ${zTableStr}`,
            `Resultado pela tabela ≈ ${formatDisplay(pelaTabela, settings)} (o computador, sem arredondar o Z, obtém ${formatDisplay(valor, settings)}).`,
            "Se o Z for negativo e sua tabela só tiver positivos: Φ(-z) = 1 - Φ(z).",
          ];
  passos.push([tTable, tableLines]);
  return passos;
}

function passosInversos(s, mu, desvio, nomeDesvio, area, z, settings) {
  const lang = settings.language;
  const areaStr = formatDisplay(area, settings);
  const zStr = formatDisplay(z, settings);
  if (lang === "en") {
    return [
      [
        "Finding Z (inverse lookup)",
        [
          `We find the Z leaving area ${areaStr} to the left: Φ(Z) = ${areaStr}.`,
          "In a Z-table, locate this probability INSIDE the table and read Z from the margins.",
          `Z = ${zStr}`,
        ],
      ],
      [
        "Converting back to original units",
        [
          `From Z = (${s} - μ) / ${nomeDesvio} we isolate: ${s} = μ + Z × ${nomeDesvio}`,
          `${s} = ${num(mu, settings)} + ${par(z, settings)} × ${num(desvio, settings)}`,
          `${s} = ${num(mu, settings)} + ${par(z * desvio, settings)} = ${num(mu + z * desvio, settings)}`,
        ],
      ],
    ];
  }
  if (lang === "es") {
    return [
      [
        "Hallando Z (camino inverso)",
        [
          `Buscamos el Z que deja área ${areaStr} a la izquierda: Φ(Z) = ${areaStr}.`,
          "En la tabla, busca este número EN EL INTERIOR y lee Z en el margen.",
          `Z = ${zStr}`,
        ],
      ],
      [
        "Volviendo a la unidad original",
        [
          `De Z = (${s} - μ) / ${nomeDesvio} despejamos: ${s} = μ + Z × ${nomeDesvio}`,
          `${s} = ${num(mu, settings)} + ${par(z, settings)} × ${num(desvio, settings)}`,
          `${s} = ${num(mu, settings)} + ${par(z * desvio, settings)} = ${num(mu + z * desvio, settings)}`,
        ],
      ],
    ];
  }
  return [
    [
      "Achando o Z (caminho inverso)",
      [
        `Procuramos o Z que deixa área ${areaStr} à esquerda: Φ(Z) = ${areaStr}.`,
        "Na tabela, procure esse número NO MEIO dela e leia o Z na margem.",
        `Z = ${zStr}`,
      ],
    ],
    [
      "Voltando para a unidade original",
      [
        `De Z = (${s} - μ) / ${nomeDesvio} isolamos: ${s} = μ + Z × ${nomeDesvio}`,
        `${s} = ${num(mu, settings)} + ${par(z, settings)} × ${num(desvio, settings)}`,
        `${s} = ${num(mu, settings)} + ${par(z * desvio, settings)} = ${num(mu + z * desvio, settings)}`,
      ],
    ],
  ];
}

function calcularBinomialNormal(tipo, inputs, settings, reqInt, reqIntValue, reqDouble) {
  const lang = settings.language;
  const strings = stringsFor(lang);
  const n = reqInt("n", 1);
  const p = reqDouble("p");
  exigir(
    p > 0.0 && p < 1.0,
    lang === "en"
      ? "For the normal approximation to Binomial, p must be strictly between 0 and 1."
      : lang === "es"
        ? "Para la aproximación normal de la Binomial, p debe estar estrictamente entre 0 y 1."
        : "Para a aproximação normal da Binomial, p deve estar entre 0 e 1 (exclusivo)."
  );

  const check = buildBinomialNormalCheck(n, p);
  const q = check.q;
  const mu = check.np;
  const variancia = check.npq;
  const sigma = Math.sqrt(variancia);
  const nq = check.nq;
  const useCC = inputs.correcao_continuidade !== false;

  const conversoes = [];
  const avisos = [];
  const medidas = [];
  const probs = [];

  if (!check.isPossible) {
    avisos.push(
      lang === "en"
        ? `np = ${num(mu, settings)} and n(1-p) = ${num(nq, settings)}: np ≥ 5 and n(1-p) ≥ 5 are recommended for a reliable normal approximation.`
        : lang === "es"
          ? `np = ${num(mu, settings)} y n(1-p) = ${num(nq, settings)}: se recomienda np ≥ 5 y n(1-p) ≥ 5 para una aproximación normal confiable.`
          : `np = ${num(mu, settings)} e n(1-p) = ${num(nq, settings)}: recomenda-se np ≥ 5 e n(1-p) ≥ 5 para que a aproximação normal seja confiável.`
    );
  }

  const ccTag =
    lang === "en"
      ? useCC
        ? "with continuity correction"
        : "without continuity correction"
      : lang === "es"
        ? useCC
          ? "con corrección de continuidad"
          : "sin corrección de continuidad"
        : useCC
          ? "com correção de continuidade"
          : "sem correção de continuidade";
  const usados = `n = ${n}, p = ${formatDisplay(p, settings)} (${ccTag})`;

  const dadosUsados =
    lang === "en"
      ? [
          `n = ${n} (number of trials)`,
          `p = ${num(p, settings)}, q = 1 - p = ${num(q, settings)}`,
          `Continuity correction (±0.5): ${useCC ? "enabled" : "disabled"}`,
        ]
      : lang === "es"
        ? [
            `n = ${n} (número de intentos)`,
            `p = ${num(p, settings)}, q = 1 - p = ${num(q, settings)}`,
            `Corrección de continuidad (±0,5): ${useCC ? "activada" : "desactivada"}`,
          ]
        : [
            `n = ${n} (número de tentativas)`,
            `p = ${num(p, settings)}, q = 1 - p = ${num(q, settings)}`,
            `Correção de continuidade (±0,5): ${useCC ? "ativada" : "desativada"}`,
          ];

  const labelMean =
    lang === "en" ? "Mean (μ = np)" : lang === "es" ? "Media (μ = np)" : "Média (μ = np)";
  const labelVar =
    lang === "en"
      ? "Variance (σ² = npq)"
      : lang === "es"
        ? "Varianza (σ² = npq)"
        : "Variância (σ² = npq)";
  const labelStd =
    lang === "en"
      ? "Standard deviation (σ = √npq)"
      : lang === "es"
        ? "Desviación estándar (σ = √npq)"
        : "Desvio padrão (σ = √npq)";

  medidas.push([labelMean, mu], [labelVar, variancia], [labelStd, sigma]);

  const npStr = num(mu, settings);
  const nqStr = num(nq, settings);
  const npqStr = num(variancia, settings);
  const npStatus = check.npOk ? "≥ 5 ✓" : "< 5 ✗";
  const nqStatus = check.nqOk ? "≥ 5 ✓" : "< 5 ✗";
  const checkTitle =
    lang === "en"
      ? "Approximation feasibility check"
      : lang === "es"
        ? "Verificación de posibilidad de la aproximación"
        : "Verificação de possibilidade da aproximação";

  let checkVerdict;
  if (check.isStrictOk) {
    checkVerdict =
      lang === "en"
        ? "Verdict: approximation is POSSIBLE and strongly recommended (np ≥ 10 and n(1-p) ≥ 10)."
        : lang === "es"
          ? "Veredicto: aproximación POSIBLE y bien recomendada (np ≥ 10 y n(1-p) ≥ 10)."
          : "Veredito: aproximação POSSÍVEL e bem recomendada (np ≥ 10 e n(1-p) ≥ 10).";
  } else if (check.isPossible) {
    checkVerdict =
      lang === "en"
        ? "Verdict: approximation is POSSIBLE by the standard rule (≥ 5); stricter textbooks prefer ≥ 10."
        : lang === "es"
          ? "Veredicto: aproximación POSIBLE por el criterio clásico (≥ 5); textos más exigentes prefieren ≥ 10."
          : "Veredito: aproximação POSSÍVEL pelo critério clássico (≥ 5); autores mais exigentes preferem ≥ 10.";
  } else {
    checkVerdict =
      lang === "en"
        ? "Verdict: approximation NOT recommended (fails np ≥ 5 and n(1-p) ≥ 5). Prefer Exact Binomial."
        : lang === "es"
          ? "Veredicto: aproximación NO recomendada (no cumple np ≥ 5 y n(1-p) ≥ 5). Prefiere Binomial exacta."
          : "Veredito: aproximação NÃO recomendada (não atende np ≥ 5 e n(1-p) ≥ 5). Prefira a Binomial exata.";
  }

  const feasibilityStep = [
    checkTitle,
    [
      `np = ${n} × ${num(p, settings)} = ${npStr} (${npStatus})`,
      `n(1 - p) = ${n} × ${num(q, settings)} = ${nqStr} (${nqStatus})`,
      `np(1 - p) = ${npqStr}`,
      checkVerdict,
    ],
  ];

  const normSetupStep = [
    lang === "en"
      ? "Equivalent Normal parameters (Y ~ N(μ, σ²))"
      : lang === "es"
        ? "Parámetros de la Normal equivalente (Y ~ N(μ, σ²))"
        : "Parâmetros da Normal equivalente (Y ~ N(μ, σ²))",
    [
      `μ = n × p = ${n} × ${num(p, settings)} = ${npStr}`,
      `σ² = n × p × (1 - p) = ${n} × ${num(p, settings)} × ${num(q, settings)} = ${npqStr}`,
      `σ = √${npqStr} = ${num(sigma, settings)}`,
    ],
  ];

  const exactBinomial = (ini, fim) => {
    if (n <= 50_000) {
      const fimEfetivo = Math.min(fim ?? n, n);
      if (fimEfetivo < ini) return 0.0;
      return somar((k) => binomialPmf(k, n, p), ini, fimEfetivo, mu, sigma);
    }
    return null;
  };

  let pergunta;
  let ccStepLines;
  let normTipo = null;
  let pontos = [];
  let targetApprox;
  let chartLower = null;
  let chartUpper = null;
  let exactRange;
  const zOf = lang === "en" ? "Z of" : "Z de";

  if (tipo === "intervalo") {
    const a = reqIntValue("a", 0, n);
    const b = reqIntValue("b", 0, n);
    exigir(
      a <= b,
      lang === "en"
        ? "a cannot be greater than b."
        : lang === "es"
          ? "a no puede ser mayor que b."
          : "a não pode ser maior que b."
    );
    const ia = inputs.incluir_a !== false;
    const ib = inputs.incluir_b !== false;
    const opA = ia ? "≤" : "<";
    const opB = ib ? "≤" : "<";
    const rotulo = `P(${a} ${opA} X ${opB} ${b})`;
    const ini = ia ? a : a + 1;
    const fim = ib ? b : b - 1;
    exactRange = [ini, fim];

    if (fim < ini) {
      targetApprox = 0.0;
      probs.push(["intervalo", rotulo, 0.0]);
      pergunta = [`${rotulo}.`];
      ccStepLines = [
        lang === "en"
          ? "There is no integer in the given bounds, so the probability is 0."
          : lang === "es"
            ? "No existe ningún número entero entre los límites indicados, así que la probabilidad es 0."
            : "Não existe número inteiro entre os limites informados, logo a probabilidade é 0.",
      ];
    } else {
      const low = useCC ? ini - 0.5 : a;
      const high = useCC ? fim + 0.5 : b;
      targetApprox = normalBetween(low, high, mu, sigma);
      probs.push(["intervalo", rotulo, targetApprox]);
      if (low === high) {
        ccStepLines = [
          lang === "en"
            ? `Without continuity correction, P(Y = ${formatG(low)}) = 0 on a continuous curve.`
            : lang === "es"
              ? `Sin corrección de continuidad, P(Y = ${formatG(low)}) = 0 en una curva continua.`
              : `Sem correção de continuidade, P(Y = ${formatG(low)}) = 0 na curva contínua.`,
        ];
      } else {
        normTipo = "intervalo";
        pontos = [low, high];
        chartLower = low;
        chartUpper = high;
        medidas.push([`${zOf} ${formatG(low)}`, (low - mu) / sigma]);
        medidas.push([`${zOf} ${formatG(high)}`, (high - mu) / sigma]);
        ccStepLines = useCC
          ? lang === "en"
            ? [
                `For integers, ${rotulo} equals ${ini} ≤ X ≤ ${fim}.`,
                `Applying continuity correction (±0.5): P(${formatG(low)} ≤ Y ≤ ${formatG(high)}).`,
              ]
            : lang === "es"
              ? [
                  `En enteros, ${rotulo} equivale a ${ini} ≤ X ≤ ${fim}.`,
                  `Aplicando corrección de continuidad (±0,5): P(${formatG(low)} ≤ Y ≤ ${formatG(high)}).`,
                ]
              : [
                  `Em inteiros, ${rotulo} equivale a ${ini} ≤ X ≤ ${fim}.`,
                  `Aplicando correção de continuidade (±0,5): P(${formatG(low)} ≤ Y ≤ ${formatG(high)}).`,
                ]
          : lang === "en"
            ? [`Without continuity correction: computing P(${formatG(low)} ≤ Y ≤ ${formatG(high)}) directly.`]
            : lang === "es"
              ? [`Sin corrección de continuidad: calculamos directamente P(${formatG(low)} ≤ Y ≤ ${formatG(high)}).`]
              : [`Sem correção de continuidade: calculamos diretamente P(${formatG(low)} ≤ Y ≤ ${formatG(high)}).`];
      }
      pergunta =
        lang === "en"
          ? [`We approximate ${rotulo} using the Normal curve N(${num(mu, settings)}, ${num(variancia, settings)}).`]
          : lang === "es"
            ? [`Aproximamos ${rotulo} usando la curva Normal N(${num(mu, settings)}, ${num(variancia, settings)}).`]
            : [`Queremos aproximar ${rotulo} usando a curva Normal N(${num(mu, settings)}, ${num(variancia, settings)}).`];
    }
  } else {
    const k = reqIntValue("k", 0, n);
    const pIgual = useCC ? normalBetween(k - 0.5, k + 0.5, mu, sigma) : 0.0;
    const pMenorIgual = normalMenor(useCC ? k + 0.5 : k, mu, sigma);
    const pMaiorIgual = normalMaior(useCC ? k - 0.5 : k, mu, sigma);
    const pMenor = normalMenor(useCC ? k - 0.5 : k, mu, sigma);
    const pMaior = normalMaior(useCC ? k + 0.5 : k, mu, sigma);

    probs.push(["igual", `P(X = ${k})`, pIgual]);
    probs.push(["menor_igual", `P(X ≤ ${k})`, pMenorIgual]);
    probs.push(["maior_igual", `P(X ≥ ${k})`, pMaiorIgual]);
    probs.push(["menor", `P(X < ${k})`, pMenor]);
    probs.push(["maior", `P(X > ${k})`, pMaior]);

    targetApprox = probs.find(([ch]) => ch === tipo)[2];
    exactRange =
      tipo === "igual"
        ? [k, k]
        : tipo === "menor_igual"
          ? [0, k]
          : tipo === "maior_igual"
            ? [k, n]
            : tipo === "menor"
              ? [0, k - 1]
              : [k + 1, n];

    if (tipo === "igual") {
      if (useCC) {
        const low = k - 0.5;
        const high = k + 0.5;
        normTipo = "intervalo";
        pontos = [low, high];
        chartLower = low;
        chartUpper = high;
        medidas.push([`${zOf} ${formatG(low)}`, (low - mu) / sigma]);
        medidas.push([`${zOf} ${formatG(high)}`, (high - mu) / sigma]);
        ccStepLines =
          lang === "en"
            ? [
                "On a continuous curve, a single point has area 0.",
                `With continuity correction, X = ${k} becomes the interval [${formatG(low)}, ${formatG(high)}]: P(${formatG(low)} ≤ Y ≤ ${formatG(high)}).`,
              ]
            : lang === "es"
              ? [
                  "En una curva continua, un punto aislado tendría área 0.",
                  `Con corrección de continuidad, X = ${k} pasa al intervalo [${formatG(low)}, ${formatG(high)}]: P(${formatG(low)} ≤ Y ≤ ${formatG(high)}).`,
                ]
              : [
                  "Na curva contínua, um ponto isolado teria área 0.",
                  `Com correção de continuidade, representamos X = ${k} pela faixa [${formatG(low)}, ${formatG(high)}]: P(${formatG(low)} ≤ Y ≤ ${formatG(high)}).`,
                ];
      } else {
        avisos.push(
          lang === "en"
            ? `To approximate P(X = ${k}), enable continuity correction (±0.5); without it, a point probability in the Normal is 0.`
            : lang === "es"
              ? `Para aproximar P(X = ${k}), activa la corrección de continuidad (±0,5); sin ella, la probabilidad puntual en la Normal es 0.`
              : `Para aproximar P(X = ${k}), ative a correção de continuidade (±0,5); sem ela, a probabilidade pontual na Normal é 0.`
        );
        ccStepLines = [
          lang === "en"
            ? `Without continuity correction, P(Y = ${k}) = 0 in the continuous Normal distribution.`
            : lang === "es"
              ? `Sin corrección de continuidad, P(Y = ${k}) = 0 en la distribución Normal continua.`
              : `Sem correção de continuidade, P(Y = ${k}) = 0 na distribuição Normal contínua.`,
        ];
      }
    } else if (tipo === "menor_igual") {
      const xCut = useCC ? k + 0.5 : k;
      normTipo = "menor_igual";
      pontos = [xCut];
      chartUpper = xCut;
      medidas.push([`${zOf} ${formatG(xCut)}`, (xCut - mu) / sigma]);
      ccStepLines = useCC
        ? [
            lang === "en"
              ? `To include ${k} from the left (X ≤ ${k}), we extend 0.5 above: P(Y ≤ ${formatG(xCut)}).`
              : lang === "es"
                ? `Para incluir ${k} por la izquierda (X ≤ ${k}), extendemos 0,5 hacia arriba: P(Y ≤ ${formatG(xCut)}).`
                : `Para incluir ${k} pela esquerda (X ≤ ${k}), estendemos 0,5 acima: P(Y ≤ ${formatG(xCut)}).`,
          ]
        : [
            lang === "en"
              ? `Without continuity correction: computing P(Y ≤ ${k}).`
              : lang === "es"
                ? `Sin corrección de continuidad: calculamos P(Y ≤ ${k}).`
                : `Sem correção de continuidade: calculamos P(Y ≤ ${k}).`,
          ];
    } else if (tipo === "menor") {
      const xCut = useCC ? k - 0.5 : k;
      normTipo = "menor_igual";
      pontos = [xCut];
      chartUpper = xCut;
      medidas.push([`${zOf} ${formatG(xCut)}`, (xCut - mu) / sigma]);
      ccStepLines = useCC
        ? [
            lang === "en"
              ? `X < ${k} for integers equals X ≤ ${k - 1}. Adding 0.5 to the included bound gives P(Y ≤ ${formatG(xCut)}).`
              : lang === "es"
                ? `X < ${k} en enteros equivale a X ≤ ${k - 1}. Sumando 0,5 al límite incluido: P(Y ≤ ${formatG(xCut)}).`
                : `X < ${k} em inteiros equivale a X ≤ ${k - 1}. Aplicando +0,5 ao limite incluído: P(Y ≤ ${formatG(xCut)}).`,
          ]
        : [
            lang === "en"
              ? `Without continuity correction: computing P(Y ≤ ${k}).`
              : lang === "es"
                ? `Sin corrección de continuidad: calculamos P(Y ≤ ${k}).`
                : `Sem correção de continuidade: calculamos P(Y ≤ ${k}).`,
          ];
    } else if (tipo === "maior_igual") {
      const xCut = useCC ? k - 0.5 : k;
      normTipo = "maior_igual";
      pontos = [xCut];
      chartLower = xCut;
      medidas.push([`${zOf} ${formatG(xCut)}`, (xCut - mu) / sigma]);
      ccStepLines = useCC
        ? [
            lang === "en"
              ? `To include ${k} from the right (X ≥ ${k}), we shift 0.5 below: P(Y ≥ ${formatG(xCut)}).`
              : lang === "es"
                ? `Para incluir ${k} por la derecha (X ≥ ${k}), retrocedemos 0,5 hacia abajo: P(Y ≥ ${formatG(xCut)}).`
                : `Para incluir ${k} pela direita (X ≥ ${k}), recuamos 0,5 abaixo: P(Y ≥ ${formatG(xCut)}).`,
          ]
        : [
            lang === "en"
              ? `Without continuity correction: computing P(Y ≥ ${k}).`
              : lang === "es"
                ? `Sin corrección de continuidad: calculamos P(Y ≥ ${k}).`
                : `Sem correção de continuidade: calculamos P(Y ≥ ${k}).`,
          ];
    } else {
      const xCut = useCC ? k + 0.5 : k;
      normTipo = "maior_igual";
      pontos = [xCut];
      chartLower = xCut;
      medidas.push([`${zOf} ${formatG(xCut)}`, (xCut - mu) / sigma]);
      ccStepLines = useCC
        ? [
            lang === "en"
              ? `X > ${k} for integers equals X ≥ ${k + 1}. Subtracting 0.5 from the included bound gives P(Y ≥ ${formatG(xCut)}).`
              : lang === "es"
                ? `X > ${k} en enteros equivale a X ≥ ${k + 1}. Restando 0,5 al límite incluido: P(Y ≥ ${formatG(xCut)}).`
                : `X > ${k} em inteiros equivale a X ≥ ${k + 1}. Subtraindo 0,5 do limite incluído: P(Y ≥ ${formatG(xCut)}).`,
          ]
        : [
            lang === "en"
              ? `Without continuity correction: computing P(Y ≥ ${k}).`
              : lang === "es"
                ? `Sin corrección de continuidad: calculamos P(Y ≥ ${k}).`
                : `Sem correção de continuidade: calculamos P(Y ≥ ${k}).`,
          ];
    }

    const targetLabel = probs.find(([ch]) => ch === tipo)[1];
    pergunta =
      lang === "en"
        ? [`We approximate ${targetLabel} using Normal N(${num(mu, settings)}, ${num(variancia, settings)}).`]
        : lang === "es"
          ? [`Aproximamos ${targetLabel} usando la Normal N(${num(mu, settings)}, ${num(variancia, settings)}).`]
          : [`Queremos aproximar ${targetLabel} usando a Normal N(${num(mu, settings)}, ${num(variancia, settings)}).`];
  }

  const exactVal = exactBinomial(exactRange[0], exactRange[1]);
  if (exactVal !== null) {
    const exactLabel =
      lang === "en"
        ? "Exact Binomial (comparison)"
        : lang === "es"
          ? "Binomial exacta (comparación)"
          : "Binomial exata (comparação)";
    medidas.push([exactLabel, exactVal]);
  }

  const ccStepTitle =
    lang === "en"
      ? "Continuity correction"
      : lang === "es"
        ? "Corrección de continuidad"
        : "Correção de continuidade";

  const zSteps =
    normTipo && pontos.length > 0
      ? passosNormais("Y", mu, sigma, "σ", normTipo, pontos, clamp01(targetApprox), settings)
      : [];

  const calculo = [feasibilityStep, normSetupStep, [ccStepTitle, ccStepLines], ...zSteps];

  const [tModel, tData, tAsked, tFinal] =
    lang === "en"
      ? ["Why this model", "Data used in calculation", "What is being asked", "Final answer"]
      : lang === "es"
        ? ["Por qué este modelo", "Datos usados en el cálculo", "Qué se pregunta", "Respuesta final"]
        : ["Por que este modelo", "Dados usados na conta", "O que está sendo perguntado", "Resposta final"];

  const passos = [
    [tModel, [strings.distDescriptions.binomial_normal]],
    [tData, dadosUsados],
    [tAsked, pergunta],
    ...calculo,
  ];

  const linhas = [];
  let resposta = "";
  for (const [chave, rotulo, rawP] of probs) {
    const pClamped = clamp01(rawP);
    const decimal = formatDisplay(pClamped, settings, 4);
    const pct = formatPercent(pClamped, settings);
    const isTarget = chave === tipo;
    linhas.push({ label: rotulo, decimal, percentage: pct, isHighlighted: isTarget });
    if (isTarget) {
      resposta = `${rotulo} ≈ ${decimal}  (${pct})`;
    }
  }

  const conclusao = [resposta];
  if (exactVal !== null) {
    const exactDec = formatDisplay(exactVal, settings, 4);
    const exactPct = formatPercent(exactVal, settings);
    conclusao.push(
      lang === "en"
        ? `For comparison, the exact Binomial calculation gives ${exactDec} (${exactPct}).`
        : lang === "es"
          ? `Para comparación, el cálculo Binomial exacto resulta en ${exactDec} (${exactPct}).`
          : `Para comparação, o cálculo Binomial exato resulta em ${exactDec} (${exactPct}).`
    );
  }
  conclusao.push(
    lang === "en"
      ? "Intermediate values are shown rounded; recalculating by hand with a Z-table may vary slightly in the last digit."
      : lang === "es"
        ? "Los valores intermedios aparecen redondeados; al recalcular a mano con tabla Z, el último dígito puede variar levemente."
        : "Os valores intermediários aparecem arredondados; refazendo à mão com a tabela Z, a última casa pode variar um pouco."
  );
  passos.push([tFinal, conclusao]);

  const formattedSteps = passos.map(([title, lines], idx) => ({
    title: `${idx + 1}. ${title}`,
    lines,
  }));

  const distPrefix =
    lang === "en" ? "Distribution" : lang === "es" ? "Distribución" : "Distribuição";

  return {
    title: `${distPrefix}: ${strings.distNames.binomial_normal}`,
    parametersSummary: usados,
    mainAnswer: resposta,
    probabilities: linhas,
    measures: medidas.map(([label, val]) => ({
      label,
      value: formatDisplay(val, settings, 4),
    })),
    steps: formattedSteps,
    conversions: conversoes,
    warnings: avisos,
    chartData: {
      kind: "continuous",
      mu,
      sigma,
      lowerBound: chartLower,
      upperBound: chartUpper,
      markers: pontos,
      symbol: "Y",
    },
    mainNumericValue: clamp01(targetApprox),
  };
}

export function calcular(distKey, tipo, inputs, settings = createDefaultSettings()) {
  const lang = settings.language || "pt";
  const strings = stringsFor(lang);
  const distMeta = DISTRIBUTION_MAP[distKey];
  if (!distMeta) {
    throw new CalculationError(`Unknown distribution: ${distKey}`);
  }

  const conversoes = [];
  const avisos = [];
  const medidas = [];
  const probs = [];
  const passos = [];

  const numVals = {
    n: converterNumero(inputs.n, "n", lang),
    p: converterNumero(inputs.p, "p", lang),
    lam: converterNumero(inputs.lam, "lam", lang),
    fator_intervalo: converterNumero(inputs.fator_intervalo, "fator_intervalo", lang),
    mu: converterNumero(inputs.mu, "mu", lang),
    sigma: converterNumero(inputs.sigma, "sigma", lang),
    variancia: converterNumero(inputs.variancia, "variancia", lang),
    k: converterNumero(inputs.k, "k", lang),
    x: converterNumero(inputs.x, "x", lang),
    xbar: converterNumero(inputs.xbar, "xbar", lang),
    a: converterNumero(inputs.a, "a", lang),
    b: converterNumero(inputs.b, "b", lang),
    prob: converterNumero(inputs.prob, "prob", lang),
  };

  const req = (nome) => {
    const val = numVals[nome];
    if (val === null || val === undefined) {
      throw new CalculationError(
        lang === "en"
          ? `Please fill in field ${nome}.`
          : lang === "es"
            ? `Completa el campo ${nome}.`
            : `Preencha o campo ${nome}.`
      );
    }
    return val;
  };

  const contagem = (nome, minimo) => {
    const valor = inteiro(req(nome), nome, lang);
    exigir(
      valor >= minimo && valor <= MAXIMO,
      lang === "en"
        ? `${nome} must be between ${minimo} and ${MAXIMO}.`
        : lang === "es"
          ? `${nome} debe estar entre ${minimo} y ${MAXIMO}.`
          : `${nome} deve estar entre ${minimo} e ${MAXIMO}.`
    );
    return valor;
  };

  const discreta = distMeta.isDiscrete;
  exigir(
    tipo !== "inverso" || !discreta,
    lang === "en"
      ? "Inverse is only available for Normal and CLT."
      : lang === "es"
        ? "Inverso solo existe para Normal y TLC."
        : "Inverso só existe para Normal e TLC."
  );
  exigir(
    tipo !== "igual" || discreta,
    lang === "en"
      ? "For a continuous variable P(X = x) = 0. Choose another type."
      : lang === "es"
        ? "En una variable continua P(X = x) = 0. Elige otro tipo."
        : "Em variável contínua P(X = x) = 0. Escolha outro tipo."
  );

  if (distKey === "binomial_normal") {
    return calcularBinomialNormal(
      tipo,
      inputs,
      settings,
      contagem,
      (nome, minimoVal, maximoVal) => {
        const valor = inteiro(req(nome), nome, lang);
        exigir(
          valor >= minimoVal && valor <= maximoVal,
          lang === "en"
            ? `${nome} is outside the possible range.`
            : lang === "es"
              ? `${nome} está fuera de los valores posibles.`
              : `${nome} está fora dos valores possíveis.`
        );
        return valor;
      },
      req
    );
  }

  let usados;
  let dadosUsados;
  let pergunta;
  let calculo;
  let destaque;
  let chartData = null;

  if (discreta) {
    let nVal = null;
    let pVal = null;
    let lamVal = null;
    let minimo;
    let maximo;

    if (distKey === "binomial") {
      nVal = contagem("n", 1);
      pVal = req("p");
      exigir(
        pVal >= 0.0 && pVal <= 1.0,
        lang === "en"
          ? "p must be between 0 and 1."
          : lang === "es"
            ? "p debe estar entre 0 y 1."
            : "p deve estar entre 0 e 1."
      );
      usados = `n = ${nVal}, p = ${formatDisplay(pVal, settings)}`;
      minimo = 0;
      maximo = nVal;
    } else if (distKey === "poisson") {
      const lamRaw = req("lam");
      const fator = numVals.fator_intervalo ?? 1.0;
      lamVal = lamRaw * fator;
      exigir(
        fator > 0.0 && lamVal > 0.0 && lamVal <= MAXIMO,
        lang === "en"
          ? "λ and the interval factor must be positive."
          : lang === "es"
            ? "λ y el factor deben ser positivos."
            : "λ e o fator devem ser positivos."
      );
      if (fator !== 1.0) {
        conversoes.push(`λ = ${formatG(lamRaw)} × ${formatG(fator)} = ${num(lamVal, settings)}`);
      }
      usados = `λ = ${formatDisplay(lamVal, settings)}`;
      minimo = 0;
      maximo = null;
    } else {
      // geometrica
      pVal = req("p");
      exigir(
        pVal > 0.0 && pVal <= 1.0,
        lang === "en"
          ? "p must be greater than 0 and at most 1."
          : lang === "es"
            ? "p debe ser mayor que 0 y como máximo 1."
            : "p deve ser maior que 0 e no máximo 1."
      );
      usados = `p = ${formatDisplay(pVal, settings)}`;
      minimo = 1;
      maximo = null;
    }

    const { pmf, prob, media, desvio } = funcoesDiscretas(distKey, nVal, pVal, lamVal);
    let ajuste = 0;
    if (distKey === "geometrica" && inputs.conta_fracassos) {
      conversoes.push(
        lang === "en"
          ? "Failures converted into trials (failures + 1)"
          : lang === "es"
            ? "Fracasos convertidos en intentos (fracasos + 1)"
            : "Fracassos convertidos em tentativas (fracassos + 1)"
      );
      ajuste = 1;
    }

    const valorDe = (nome) => {
      const valor = inteiro(req(nome), nome, lang) + ajuste;
      const limiteSup = maximo ?? MAXIMO;
      exigir(
        valor >= minimo && valor <= limiteSup,
        lang === "en"
          ? `${nome} is outside the possible range.`
          : lang === "es"
            ? `${nome} está fuera de los valores posibles.`
            : `${nome} está fora dos valores possíveis.`
      );
      return valor;
    };

    let ini;
    let fim;
    if (tipo === "intervalo") {
      const a = valorDe("a");
      const b = valorDe("b");
      exigir(
        a <= b,
        lang === "en"
          ? "a cannot be greater than b."
          : lang === "es"
            ? "a no puede ser mayor que b."
            : "a não pode ser maior que b."
      );
      const ia = inputs.incluir_a !== false;
      const ib = inputs.incluir_b !== false;
      const opA = ia ? "≤" : "<";
      const opB = ib ? "≤" : "<";
      const rotulo = `P(${a} ${opA} X ${opB} ${b})`;
      ini = ia ? a : a + 1;
      fim = ib ? b : b - 1;
      probs.push(["intervalo", rotulo, prob(ini, fim)]);
      pergunta =
        lang === "en"
          ? [
              `We want ${rotulo}.`,
              `Since X only takes integer values, this means X from ${ini} to ${fim} (an excluded bound shifts inward by 1).`,
            ]
          : lang === "es"
            ? [
                `Queremos ${rotulo}.`,
                `Como X solo toma enteros, esto es X de ${ini} hasta ${fim} (un límite excluido avanza 1 unidad hacia adentro).`,
              ]
            : [
                `Queremos ${rotulo}.`,
                `Como X só assume inteiros, isso é X de ${ini} até ${fim} (um limite excluído anda 1 unidade para dentro).`,
              ];
    } else {
      const k = valorDe("k");
      probs.push(["igual", `P(X = ${k})`, pmf(k)]);
      probs.push(["menor_igual", `P(X ≤ ${k})`, prob(minimo, k)]);
      probs.push(["maior_igual", `P(X ≥ ${k})`, prob(k, null)]);
      probs.push(["menor", `P(X < ${k})`, prob(minimo, k - 1)]);
      probs.push(["maior", `P(X > ${k})`, prob(k + 1, null)]);

      if (tipo === "igual") {
        ini = k;
        fim = k;
      } else if (tipo === "menor_igual") {
        ini = minimo;
        fim = k;
      } else if (tipo === "maior_igual") {
        ini = k;
        fim = null;
      } else if (tipo === "menor") {
        ini = minimo;
        fim = k - 1;
      } else {
        ini = k + 1;
        fim = null;
      }

      const fraseMap = {
        pt: {
          igual: `exatamente ${k}`,
          menor_igual: `no máximo ${k} (inclui o ${k})`,
          maior_igual: `pelo menos ${k} (inclui o ${k})`,
          menor: `menos de ${k} (NÃO inclui o ${k})`,
          maior: `mais de ${k} (NÃO inclui o ${k})`,
        },
        en: {
          igual: `exactly ${k}`,
          menor_igual: `at most ${k} (includes ${k})`,
          maior_igual: `at least ${k} (includes ${k})`,
          menor: `less than ${k} (does NOT include ${k})`,
          maior: `more than ${k} (does NOT include ${k})`,
        },
        es: {
          igual: `exactamente ${k}`,
          menor_igual: `como máximo ${k} (incluye el ${k})`,
          maior_igual: `al menos ${k} (incluye el ${k})`,
          menor: `menos de ${k} (NO incluye el ${k})`,
          maior: `más de ${k} (NO incluye el ${k})`,
        },
      };
      const frase = (fraseMap[lang] || fraseMap.pt)[tipo] || "";
      const targetLabel = probs.find(([ch]) => ch === tipo)[1];
      pergunta = [
        lang === "en"
          ? `The problem asks for ${frase}: ${targetLabel}.`
          : lang === "es"
            ? `La pregunta pide ${frase}: ${targetLabel}.`
            : `A questão pede ${frase}: ${targetLabel}.`,
      ];
    }

    const labelMean = lang === "en" ? "Mean" : lang === "es" ? "Media" : "Média";
    const labelVar =
      lang === "en" ? "Variance" : lang === "es" ? "Varianza" : "Variância";
    const labelStd =
      lang === "en"
        ? "Standard deviation"
        : lang === "es"
          ? "Desviación estándar"
          : "Desvio padrão";

    medidas.push([labelMean, media]);
    if (distKey === "binomial") {
      medidas.push([labelVar, desvio * desvio]);
    }
    medidas.push([labelStd, desvio]);
    destaque = tipo;

    let resumo;
    if (distKey === "binomial") {
      dadosUsados =
        lang === "en"
          ? [
              `n = ${nVal} (number of trials)`,
              `p = ${num(pVal, settings)} (success probability per trial)`,
            ]
          : lang === "es"
            ? [
                `n = ${nVal} (número de intentos)`,
                `p = ${num(pVal, settings)} (probabilidad de éxito en cada uno)`,
              ]
            : [
                `n = ${nVal} (número de tentativas)`,
                `p = ${num(pVal, settings)} (chance de sucesso em cada uma)`,
              ];
      resumo = [
        `${labelMean} = n × p = ${nVal} × ${num(pVal, settings)} = ${num(media, settings)}`,
        `${labelVar} = n × p × (1-p) = ${nVal} × ${num(pVal, settings)} × ${num(1.0 - pVal, settings)} = ${num(desvio * desvio, settings)}`,
        `${labelStd} = √${labelVar.toLowerCase()} = ${num(desvio, settings)}`,
      ];
    } else if (distKey === "poisson") {
      dadosUsados =
        lang === "en"
          ? [`λ = ${num(lamVal, settings)} (average occurrences in the target interval)`]
          : lang === "es"
            ? [`λ = ${num(lamVal, settings)} (media de ocurrencias en el intervalo pedido)`]
            : [`λ = ${num(lamVal, settings)} (média de ocorrências no intervalo perguntado)`];
      resumo = [
        `${labelMean} = λ = ${num(media, settings)}`,
        `${labelStd} = √λ = √${num(lamVal, settings)} = ${num(desvio, settings)}`,
      ];
    } else {
      dadosUsados =
        lang === "en"
          ? [`p = ${num(pVal, settings)} (success probability per trial)`]
          : lang === "es"
            ? [`p = ${num(pVal, settings)} (probabilidad de éxito en cada intento)`]
            : [`p = ${num(pVal, settings)} (chance de sucesso em cada tentativa)`];
      resumo = [
        `${labelMean} = 1 / p = 1 / ${num(pVal, settings)} = ${num(media, settings)}`,
        `${labelStd} = √(1-p) / p = √${num(1.0 - pVal, settings)} / ${num(pVal, settings)} = ${num(desvio, settings)}`,
      ];
    }

    const valor = clamp01(probs.find(([ch]) => ch === destaque)[2]);
    const measuresTitle =
      lang === "en"
        ? "Distribution measures"
        : lang === "es"
          ? "Medidas de la distribución"
          : "Medidas da distribuição";

    calculo = [
      ...passosDiscretos(distKey, nVal, pVal, lamVal, ini, fim, valor, prob, settings),
      [measuresTitle, resumo],
    ];
    chartData = buildDiscreteChart(pmf, minimo, maximo, media, desvio, ini, fim);
  } else {
    const mu = req("mu");
    let sigma = numVals.sigma;
    if (sigma === null || sigma === undefined) {
      const variancia = numVals.variancia;
      exigir(
        variancia !== null && variancia !== undefined && variancia > 0.0,
        lang === "en"
          ? "Enter sigma or a positive variance."
          : lang === "es"
            ? "Ingresa sigma o una varianza positiva."
            : "Preencha sigma ou uma variância positiva."
      );
      sigma = Math.sqrt(variancia);
      conversoes.push(`σ = √${formatG(variancia)} = ${formatDisplay(sigma, settings)}`);
    }
    exigir(
      sigma > 0.0,
      lang === "en"
        ? "σ must be greater than 0."
        : lang === "es"
          ? "σ debe ser mayor que 0."
          : "σ deve ser maior que 0."
    );

    let usadosBuilder = `μ = ${formatDisplay(mu, settings)}, σ = ${formatDisplay(sigma, settings)}`;
    let s = "X";
    let divisor = 1;
    let nSample = null;
    let desvio = sigma;

    if (distKey === "tlc") {
      const n = contagem("n", 1);
      nSample = n;
      desvio = sigma / Math.sqrt(n);
      usadosBuilder += `, n = ${n}`;
      s = "X̄";
      const seLabel =
        lang === "en"
          ? "Standard error (σ/√n)"
          : lang === "es"
            ? "Error estándar (σ/√n)"
            : "Erro padrão (σ/√n)";
      medidas.push([seLabel, desvio]);
      if (n < 30) {
        avisos.push(
          lang === "en"
            ? `n = ${n} < 30: the normal approximation is only reliable if the population is already roughly normal.`
            : lang === "es"
              ? `n = ${n} < 30: la aproximación normal solo es segura si la población ya es aproximadamente normal.`
              : `n = ${n} < 30: a aproximação normal só é segura se a população já for aproximadamente normal.`
        );
      }
      if (inputs.valores_sao_soma) {
        divisor = n;
      }
    }
    usados = usadosBuilder;

    const valorDe = (nome) => {
      const valor = req(nome);
      if (divisor !== 1) {
        const wordMean = lang === "en" ? "mean" : lang === "es" ? "media" : "média";
        conversoes.push(`Total ${formatG(valor)} / ${nSample} = ${wordMean} ${num(valor / nSample, settings)}`);
      }
      return valor / divisor;
    };

    const nomeDesvio =
      distKey !== "tlc" ? "σ" : lang === "en" ? "SE" : lang === "es" ? "EE" : "EP";

    dadosUsados =
      lang === "en"
        ? [
            `μ = ${num(mu, settings)} (population mean)`,
            `σ = ${num(sigma, settings)} (population standard deviation)`,
            ...(distKey === "tlc" ? [`n = ${nSample} (sample size)`] : []),
          ]
        : lang === "es"
          ? [
              `μ = ${num(mu, settings)} (media de la población)`,
              `σ = ${num(sigma, settings)} (desviación estándar de la población)`,
              ...(distKey === "tlc" ? [`n = ${nSample} (tamaño de la muestra)`] : []),
            ]
          : [
              `μ = ${num(mu, settings)} (média da população)`,
              `σ = ${num(sigma, settings)} (desvio padrão da população)`,
              ...(distKey === "tlc" ? [`n = ${nSample} (tamanho da amostra)`] : []),
            ];

    const tlcHeader =
      distKey === "tlc"
        ? [
            [
              lang === "en"
                ? "Standard error"
                : lang === "es"
                  ? "Error estándar"
                  : "Erro padrão",
              [
                lang === "en"
                  ? "A sample mean varies less than an individual observation."
                  : lang === "es"
                    ? "La media de una muestra varía menos que un valor individual."
                    : "A média de uma amostra varia menos que um valor individual.",
                `${nomeDesvio} = σ / √n = ${num(sigma, settings)} / √${nSample} = ${num(sigma, settings)} / ${num(Math.sqrt(nSample), settings)} = ${num(desvio, settings)}`,
              ],
            ],
          ]
        : [];

    if (tipo === "inverso") {
      let area = req("prob");
      exigir(
        area > 0.0 && area < 1.0,
        lang === "en"
          ? "Probability must be between 0 and 1."
          : lang === "es"
            ? "La probabilidad debe estar entre 0 y 1."
            : "A probabilidade deve estar entre 0 e 1."
      );
      if (inputs.cauda === "direita") {
        const comp = 1.0 - area;
        const leftLabel =
          lang === "en"
            ? "Left-tail area"
            : lang === "es"
              ? "Área a la izquierda"
              : "Área à esquerda";
        conversoes.push(`${leftLabel} = 1 - ${formatG(area)} = ${num(comp, settings)}`);
        area = comp;
        exigir(
          area > 0.0 && area < 1.0,
          lang === "en"
            ? "Probability is too extreme."
            : lang === "es"
              ? "Probabilidad demasiado extrema."
              : "Probabilidade extrema demais."
        );
      }
      const z = normalInvCdf(area);
      const targetVal = mu + z * desvio;
      const areaStr = formatDisplay(area, settings);
      const invLabel =
        lang === "en"
          ? `${s} such that P(${s} ≤ value) = ${areaStr}`
          : `${s} tal que P(${s} ≤ valor) = ${areaStr}`;
      const zLabel =
        lang === "en"
          ? "Corresponding Z"
          : lang === "es"
            ? "Z correspondiente"
            : "Z correspondente";
      medidas.push([invLabel, targetVal], [zLabel, z]);
      if (divisor !== 1) {
        avisos.push(
          lang === "en"
            ? `The result is a MEAN; multiply by ${nSample} to get the total.`
            : lang === "es"
              ? `El resultado es una MEDIA; para el total multiplica por ${nSample}.`
              : `O resultado é uma MÉDIA; para o total multiplique por ${nSample}.`
        );
      }
      pergunta = [
        lang === "en"
          ? `We want the value of ${s} that leaves area ${areaStr} to the left.`
          : lang === "es"
            ? `Queremos el valor de ${s} que deja un área ${areaStr} a la izquierda.`
            : `Queremos o valor de ${s} que deixa área ${areaStr} à esquerda.`,
      ];
      calculo = [...tlcHeader, ...passosInversos(s, mu, desvio, nomeDesvio, area, z, settings)];
      destaque = "inverso";
      chartData = {
        kind: "continuous",
        mu,
        sigma: desvio,
        lowerBound: null,
        upperBound: targetVal,
        markers: [targetVal],
        symbol: s,
      };
    } else if (tipo === "intervalo") {
      const a = valorDe("a");
      const b = valorDe("b");
      exigir(
        a <= b,
        lang === "en"
          ? "a cannot be greater than b."
          : lang === "es"
            ? "a no puede ser mayor que b."
            : "a não pode ser maior que b."
      );
      const area =
        a > mu
          ? normalMaior(a, mu, desvio) - normalMaior(b, mu, desvio)
          : normalMenor(b, mu, desvio) - normalMenor(a, mu, desvio);
      const rotulo = `P(${formatG(a)} ≤ ${s} ≤ ${formatG(b)})`;
      probs.push(["intervalo", rotulo, area]);
      const zOf = lang === "en" ? "Z of" : "Z de";
      medidas.push([`${zOf} a = ${formatG(a)}`, (a - mu) / desvio]);
      medidas.push([`${zOf} b = ${formatG(b)}`, (b - mu) / desvio]);
      destaque = "intervalo";
      pergunta = [
        lang === "en" ? `We want ${rotulo}.` : `Queremos ${rotulo}.`,
      ];
      calculo = [
        ...tlcHeader,
        ...passosNormais(s, mu, desvio, nomeDesvio, tipo, [a, b], clamp01(area), settings),
      ];
      chartData = {
        kind: "continuous",
        mu,
        sigma: desvio,
        lowerBound: a,
        upperBound: b,
        markers: [a, b],
        symbol: s,
      };
    } else {
      const x = valorDe(distKey === "tlc" ? "xbar" : "x");
      const pMenor = normalMenor(x, mu, desvio);
      const pMaior = normalMaior(x, mu, desvio);
      probs.push(["menor_igual", `P(${s} ≤ ${formatG(x)})`, pMenor]);
      probs.push(["maior_igual", `P(${s} ≥ ${formatG(x)})`, pMaior]);
      const zOf = lang === "en" ? "Z of" : "Z de";
      medidas.push([`${zOf} ${formatG(x)}`, (x - mu) / desvio]);
      destaque =
        tipo === "menor" ? "menor_igual" : tipo === "maior" ? "maior_igual" : tipo;
      const targetPair = probs.find(([ch]) => ch === destaque);
      const [rotulo, valor] = [targetPair[1], targetPair[2]];
      pergunta = [lang === "en" ? `We want ${rotulo}.` : `Queremos ${rotulo}.`];
      calculo = [
        ...tlcHeader,
        ...passosNormais(s, mu, desvio, nomeDesvio, tipo, [x], clamp01(valor), settings),
      ];
      const isLeft = destaque === "menor_igual";
      chartData = {
        kind: "continuous",
        mu,
        sigma: desvio,
        lowerBound: isLeft ? null : x,
        upperBound: isLeft ? x : null,
        markers: [x],
        symbol: s,
      };
    }
  }

  const [tModel, tData, tAdjust, tAsked, tFinal] =
    lang === "en"
      ? [
          "Why this model",
          "Data used in calculation",
          "Data adjustments before calculating",
          "What is being asked",
          "Final answer",
        ]
      : lang === "es"
        ? [
            "Por qué este modelo",
            "Datos usados en el cálculo",
            "Ajustes en los datos antes de calcular",
            "Qué se pregunta",
            "Respuesta final",
          ]
        : [
            "Por que este modelo",
            "Dados usados na conta",
            "Ajustes nos dados antes de calcular",
            "O que está sendo perguntado",
            "Resposta final",
          ];

  passos.push([tModel, [strings.distDescriptions[distKey]]]);
  passos.push([tData, dadosUsados]);
  if (conversoes.length > 0) {
    const adjustNote =
      lang === "en"
        ? "This adjustment puts the inputs in the same unit/convention required by the formula."
        : lang === "es"
          ? "El ajuste coloca los datos en la misma unidad/convención que exige la fórmula."
          : "O ajuste coloca os dados na mesma unidade/convenção que a fórmula exige.";
    passos.push([tAdjust, [...conversoes, adjustNote]]);
  }
  passos.push([tAsked, pergunta]);
  passos.push(...calculo);

  const linhas = [];
  let resposta = "";
  let mainNumericValue = null;
  for (const [chave, rotulo, rawP] of probs) {
    const p = clamp01(rawP);
    const decimal = formatDisplay(p, settings, 4);
    const pct = formatPercent(p, settings);
    const isTarget = chave === destaque;
    linhas.push({ label: rotulo, decimal, percentage: pct, isHighlighted: isTarget });
    if (isTarget) {
      resposta = `${rotulo} = ${decimal}  (${pct})`;
      mainNumericValue = p;
    }
  }

  let conclusao;
  if (tipo === "inverso") {
    const targetMeasure = medidas[medidas.length - 2];
    mainNumericValue = targetMeasure[1];
    resposta = `${targetMeasure[0]}\n→ ${formatDisplay(targetMeasure[1], settings, 4)}`;
    conclusao = [resposta];
  } else {
    conclusao =
      lang === "en"
        ? [
            resposta,
            "To convert from decimal to percentage, multiply by 100.",
            "Intermediate values are shown rounded; recalculating by hand may vary slightly in the last digit.",
          ]
        : lang === "es"
          ? [
              resposta,
              "Para pasar de decimal a porcentaje, multiplicamos por 100.",
              "Los valores intermedios aparecen redondeados; al recalcular a mano, el último dígito puede variar levemente.",
            ]
          : [
              resposta,
              "Para ir de decimal a porcentagem, multiplicamos por 100.",
              "Os valores intermediários aparecem arredondados; refazendo à mão, a última casa pode variar um pouco.",
            ];
  }
  passos.push([tFinal, conclusao]);

  const formattedSteps = passos.map(([title, lines], idx) => ({
    title: `${idx + 1}. ${title}`,
    lines,
  }));

  const distPrefix =
    lang === "en" ? "Distribution" : lang === "es" ? "Distribución" : "Distribuição";

  return {
    title: `${distPrefix}: ${strings.distNames[distKey]}`,
    parametersSummary: usados,
    mainAnswer: resposta,
    probabilities: linhas,
    measures: medidas.map(([label, val]) => ({
      label,
      value: formatDisplay(val, settings, 4),
    })),
    steps: formattedSteps,
    conversions: conversoes,
    warnings: avisos,
    chartData,
    mainNumericValue,
  };
}
