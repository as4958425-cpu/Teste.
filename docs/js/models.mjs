export const DISTRIBUTIONS = Object.freeze([
  {
    key: "binomial",
    formulaSummary: "X ~ Bin(n, p)",
    isDiscrete: true,
  },
  {
    key: "binomial_normal",
    formulaSummary: "X ~ Bin(n,p) ≈ N(np, npq)",
    isDiscrete: true,
  },
  {
    key: "poisson",
    formulaSummary: "X ~ Poisson(λ)",
    isDiscrete: true,
  },
  {
    key: "geometrica",
    formulaSummary: "X ~ Geo(p), k ≥ 1",
    isDiscrete: true,
  },
  {
    key: "normal",
    formulaSummary: "X ~ N(μ, σ²)",
    isDiscrete: false,
  },
  {
    key: "tlc",
    formulaSummary: "X̄ ~ N(μ, σ²/n)",
    isDiscrete: false,
  },
]);

export const DISTRIBUTION_MAP = Object.freeze(
  Object.fromEntries(DISTRIBUTIONS.map((d) => [d.key, d]))
);

export function distributionFromKey(key) {
  return DISTRIBUTION_MAP[key] || null;
}

export const CALC_TYPES = Object.freeze([
  "igual",
  "menor_igual",
  "maior_igual",
  "menor",
  "maior",
  "intervalo",
  "inverso",
]);

export function availableCalcTypes(distKey) {
  const dist = DISTRIBUTION_MAP[distKey];
  if (!dist) return CALC_TYPES;
  return CALC_TYPES.filter((type) => {
    if (dist.isDiscrete && type === "inverso") return false;
    if (!dist.isDiscrete && type === "igual") return false;
    return true;
  });
}

export const TAILS = Object.freeze(["esquerda", "direita"]);

export const FIELDS = Object.freeze([
  { key: "n", isBoolean: false, defaultBoolean: false, inputMode: "numeric" },
  { key: "p", isBoolean: false, defaultBoolean: false, inputMode: "text" },
  { key: "lam", isBoolean: false, defaultBoolean: false, inputMode: "decimal" },
  { key: "fator_intervalo", isBoolean: false, defaultBoolean: false, inputMode: "decimal" },
  { key: "mu", isBoolean: false, defaultBoolean: false, inputMode: "decimal" },
  { key: "sigma", isBoolean: false, defaultBoolean: false, inputMode: "decimal" },
  { key: "variancia", isBoolean: false, defaultBoolean: false, inputMode: "decimal" },
  { key: "k", isBoolean: false, defaultBoolean: false, inputMode: "numeric" },
  { key: "x", isBoolean: false, defaultBoolean: false, inputMode: "decimal" },
  { key: "xbar", isBoolean: false, defaultBoolean: false, inputMode: "decimal" },
  { key: "a", isBoolean: false, defaultBoolean: false, inputMode: "decimal" },
  { key: "b", isBoolean: false, defaultBoolean: false, inputMode: "decimal" },
  { key: "prob", isBoolean: false, defaultBoolean: false, inputMode: "text" },
  { key: "incluir_a", isBoolean: true, defaultBoolean: true },
  { key: "incluir_b", isBoolean: true, defaultBoolean: true },
  { key: "conta_fracassos", isBoolean: true, defaultBoolean: false },
  { key: "correcao_continuidade", isBoolean: true, defaultBoolean: true },
  { key: "valores_sao_soma", isBoolean: true, defaultBoolean: false },
  { key: "cauda", isBoolean: false, defaultBoolean: false },
]);

export const FIELD_MAP = Object.freeze(
  Object.fromEntries(FIELDS.map((f) => [f.key, f]))
);

export function createDefaultInputs(overrides = {}) {
  return {
    n: "",
    p: "",
    lam: "",
    fator_intervalo: "",
    mu: "",
    sigma: "",
    variancia: "",
    k: "",
    x: "",
    xbar: "",
    a: "",
    b: "",
    prob: "",
    incluir_a: true,
    incluir_b: true,
    conta_fracassos: false,
    correcao_continuidade: true,
    valores_sao_soma: false,
    cauda: "esquerda",
    ...overrides,
  };
}

export function fieldDisplayValue(inputs, fieldKey) {
  const meta = FIELD_MAP[fieldKey];
  if (meta && meta.isBoolean) {
    return inputs[fieldKey] ? "sim" : "não";
  }
  if (fieldKey === "cauda") {
    return inputs.cauda === "direita" ? "direita" : "esquerda";
  }
  return inputs[fieldKey] ?? "";
}

export function relevantFields(distKey, calcType) {
  const dist = DISTRIBUTION_MAP[distKey];
  if (!dist) return [];
  let base;
  switch (distKey) {
    case "binomial":
      base = ["n", "p"];
      break;
    case "binomial_normal":
      base = ["n", "p", "correcao_continuidade"];
      break;
    case "poisson":
      base = ["lam", "fator_intervalo"];
      break;
    case "geometrica":
      base = ["p", "conta_fracassos"];
      break;
    case "normal":
      base = ["mu", "sigma", "variancia"];
      break;
    case "tlc":
      base = ["mu", "sigma", "variancia", "n", "valores_sao_soma"];
      break;
    default:
      base = [];
  }

  if (calcType === "intervalo") {
    const extras = dist.isDiscrete ? ["a", "b", "incluir_a", "incluir_b"] : ["a", "b"];
    return [...base, ...extras];
  }
  if (calcType === "inverso") {
    return [...base, "prob", "cauda"];
  }
  const target = dist.isDiscrete ? "k" : distKey === "tlc" ? "xbar" : "x";
  return [...base, target];
}

export const LANGUAGES = Object.freeze([
  { code: "pt", label: "Português", aiLanguageName: "português" },
  { code: "en", label: "English", aiLanguageName: "inglês (English)" },
  { code: "es", label: "Español", aiLanguageName: "espanhol (Español)" },
]);

export const NOTATIONS = Object.freeze(["normal", "scientific", "engineering"]);

export const AI_PROVIDERS = Object.freeze([
  { key: "gemini", label: "Google Gemini" },
  { key: "openai", label: "OpenAI (ChatGPT)" },
]);

export function createDefaultSettings(overrides = {}) {
  return {
    language: "pt",
    notation: "normal",
    fixDecimals: null,
    useCustomApiKey: true,
    aiProvider: "gemini",
    customApiKey: "",
    theme: "auto",
    ...overrides,
  };
}
