const LANCZOS_COEFFS = [
  0.99999999999980993,
  676.5203681218851,
  -1259.1392167224028,
  771.32342877765313,
  -176.61502916214059,
  12.507343278686905,
  -0.13857109526572012,
  9.9843695780195716e-6,
  1.5056327351493116e-7,
];

export function lgamma(x) {
  if (x < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * x)) - lgamma(1.0 - x);
  }
  const z = x - 1.0;
  let sum = LANCZOS_COEFFS[0];
  for (let i = 1; i < LANCZOS_COEFFS.length; i++) {
    sum += LANCZOS_COEFFS[i] / (z + i);
  }
  const t = z + 7.5;
  return 0.5 * Math.log(2.0 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(sum);
}

export function erfc(x) {
  if (Number.isNaN(x)) return Number.NaN;
  if (x === Number.POSITIVE_INFINITY) return 0.0;
  if (x === Number.NEGATIVE_INFINITY) return 2.0;

  const absX = Math.abs(x);
  if (absX > 27.0) {
    return x > 0.0 ? 0.0 : 2.0;
  }

  let result;
  if (absX <= 0.46875) {
    const a = [
      3.16112374387056560e00,
      1.13864154151050156e02,
      3.77485237685302021e02,
      3.20937758913846947e03,
      1.85777706184603153e-1,
    ];
    const b = [
      2.36012909523441209e01,
      2.44024637934444173e02,
      1.28261652607737228e03,
      2.84423683343917062e03,
    ];
    const ysq = absX * absX;
    let xnum = a[4] * ysq;
    let xden = ysq;
    for (let i = 0; i < 3; i++) {
      xnum = (xnum + a[i]) * ysq;
      xden = (xden + b[i]) * ysq;
    }
    const erfVal = (absX * (xnum + a[3])) / (xden + b[3]);
    result = x > 0.0 ? 1.0 - erfVal : 1.0 + erfVal;
  } else if (absX <= 4.0) {
    const c = [
      5.64188496988670089e-1,
      8.88314979438837594e00,
      6.61191906371416295e01,
      2.98635138197400131e02,
      8.81952221241769090e02,
      1.71204761263407058e03,
      2.05107837782607147e03,
      1.23033935479799725e03,
      2.15311535474403846e-8,
    ];
    const d = [
      1.57449261107098347e01,
      1.17693950891312499e02,
      5.37181101862009858e02,
      1.62138957456669019e03,
      3.29079923573345963e03,
      4.36261909014324716e03,
      3.43936767414372164e03,
      1.23033935480374942e03,
    ];
    let xnum = c[8] * absX;
    let xden = absX;
    for (let i = 0; i < 7; i++) {
      xnum = (xnum + c[i]) * absX;
      xden = (xden + d[i]) * absX;
    }
    const temp = (xnum + c[7]) / (xden + d[7]);
    const ysq = Math.floor(absX * 16.0) / 16.0;
    const del = (absX - ysq) * (absX + ysq);
    const erfcAbs = Math.exp(-ysq * ysq) * Math.exp(-del) * temp;
    result = x < 0.0 ? 2.0 - erfcAbs : erfcAbs;
  } else {
    const p = [
      3.05326634961232344e-1,
      3.60344899949804439e-1,
      1.25781726111229246e-1,
      1.60837851487422766e-2,
      6.58749161529837803e-4,
      1.63153871373020978e-2,
    ];
    const q = [
      2.56852019228982231e00,
      1.87295284992346047e00,
      5.27905102951428412e-1,
      6.05183413124413191e-2,
      2.33520497626869185e-3,
    ];
    const ysq = 1.0 / (absX * absX);
    let xnum = p[5] * ysq;
    let xden = ysq;
    for (let i = 0; i < 4; i++) {
      xnum = (xnum + p[i]) * ysq;
      xden = (xden + q[i]) * ysq;
    }
    const temp = (ysq * (xnum + p[4])) / (xden + q[4]);
    const res = (1.0 / Math.sqrt(Math.PI) - temp) / absX;
    const ysq16 = Math.floor(absX * 16.0) / 16.0;
    const del = (absX - ysq16) * (absX + ysq16);
    const erfcAbs = Math.exp(-ysq16 * ysq16) * Math.exp(-del) * res;
    result = x < 0.0 ? 2.0 - erfcAbs : erfcAbs;
  }

  return Math.min(2.0, Math.max(0.0, result));
}

export function normalMenor(x, mu, sigma) {
  return 0.5 * erfc(-(x - mu) / (sigma * Math.SQRT2));
}

export function normalMaior(x, mu, sigma) {
  return 0.5 * erfc((x - mu) / (sigma * Math.SQRT2));
}

export function normalInvCdf(p) {
  if (!(p > 0.0 && p < 1.0)) {
    throw new Error("Probability must be between 0 and 1.");
  }

  const a = [
    -3.969683028665376e+01,
    2.209460984245205e+02,
    -2.759285104469687e+02,
    1.383577518672690e+02,
    -3.066479806614716e+01,
    2.506628277459239e+00,
  ];
  const b = [
    -5.447609879822406e+01,
    1.615858368580409e+02,
    -1.556989798598866e+02,
    6.680131188771972e+01,
    -1.328068155288572e+01,
  ];
  const c = [
    -7.784894002430293e-03,
    -3.223964580411365e-01,
    -2.400758277161838e+00,
    -2.549732539343734e+00,
    4.374664141464968e+00,
    2.938163982698783e+00,
  ];
  const d = [
    7.784695709041462e-03,
    3.224671290700398e-01,
    2.445134137142996e+00,
    3.754408661907416e+00,
  ];

  const pLow = 0.02425;
  const pHigh = 1.0 - pLow;

  let x;
  if (p < pLow) {
    const q = Math.sqrt(-2.0 * Math.log(p));
    x =
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1.0);
  } else if (p <= pHigh) {
    const q = p - 0.5;
    const r = q * q;
    x =
      ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1.0);
  } else {
    const q = Math.sqrt(-2.0 * Math.log(1.0 - p));
    x =
      -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1.0);
  }

  const invSqrt2Pi = 1.0 / Math.sqrt(2.0 * Math.PI);
  for (let i = 0; i < 2; i++) {
    const err = normalMenor(x, 0.0, 1.0) - p;
    const pdf = invSqrt2Pi * Math.exp(-0.5 * x * x);
    if (pdf > 0.0) {
      const u = err / pdf;
      x -= u / (1.0 + 0.5 * x * u);
    }
  }
  return x;
}

export function binomialPmf(k, n, p) {
  if (k < 0 || k > n) return 0.0;
  if (p === 0.0 || p === 1.0) {
    return k === n * p ? 1.0 : 0.0;
  }
  return Math.exp(
    lgamma(n + 1.0) -
      lgamma(k + 1.0) -
      lgamma(n - k + 1.0) +
      k * Math.log(p) +
      (n - k) * Math.log1p(-p)
  );
}

export function poissonPmf(k, lam) {
  if (k < 0) return 0.0;
  return Math.exp(k * Math.log(lam) - lam - lgamma(k + 1.0));
}

export function combExactString(n, k) {
  if (k < 0 || k > n) return "0";
  const kk = Math.min(k, n - k);
  let result = 1n;
  for (let i = 1; i <= kk; i++) {
    result = (result * BigInt(n - kk + i)) / BigInt(i);
  }
  return result.toString();
}

export function factorialExactString(x) {
  let result = 1n;
  for (let i = 2; i <= x; i++) {
    result *= BigInt(i);
  }
  return result.toString();
}
