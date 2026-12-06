/**
 * Exact decimal string & BigInt-backed statistical rounding (ABNT NBR 5891 / HALF_EVEN)
 * matching Java's BigDecimal.valueOf(double).setScale(..., RoundingMode.HALF_EVEN).
 */

function parseNumberParts(value) {
  const s = value.toString();
  const sign = s.startsWith("-") ? -1 : 1;
  const unsigned = sign < 0 ? s.slice(1) : s;
  const [mantissaPart, expPart] = unsigned.split(/[eE]/);
  const exp10 = expPart ? parseInt(expPart, 10) : 0;
  const dotIdx = mantissaPart.indexOf(".");
  let rawDigits;
  let fracLen;
  if (dotIdx === -1) {
    rawDigits = mantissaPart;
    fracLen = 0;
  } else {
    rawDigits = mantissaPart.slice(0, dotIdx) + mantissaPart.slice(dotIdx + 1);
    fracLen = mantissaPart.length - dotIdx - 1;
  }
  const trimmed = rawDigits.replace(/^0+/, "") || "0";
  const scale = fracLen - exp10; // value = sign * BigInt(trimmed) * 10^(-scale)
  return {
    sign,
    digits: BigInt(trimmed),
    scale,
  };
}

function roundBigIntHalfEven(digits, cutPlaces) {
  if (cutPlaces <= 0) {
    return digits * 10n ** BigInt(-cutPlaces);
  }
  const divisor = 10n ** BigInt(cutPlaces);
  const quotient = digits / divisor;
  const remainder = digits % divisor;
  const half = divisor / 2n;
  if (remainder > half) return quotient + 1n;
  if (remainder === half && quotient % 2n === 1n) return quotient + 1n;
  return quotient;
}

function formatScaledBigInt(sign, scaledAbs, decimals) {
  if (scaledAbs === 0n) {
    return decimals > 0 ? `0.${"0".repeat(decimals)}` : "0";
  }
  const raw = scaledAbs.toString();
  const prefix = sign < 0 ? "-" : "";
  if (decimals <= 0) {
    return prefix + raw;
  }
  if (raw.length <= decimals) {
    return `${prefix}0.${raw.padStart(decimals, "0")}`;
  }
  const split = raw.length - decimals;
  return `${prefix}${raw.slice(0, split)}.${raw.slice(split)}`;
}

function roundHalfEvenToString(value, decimals, stripTrailing = false) {
  if (value === 0) {
    if (stripTrailing || decimals <= 0) return "0";
    return `0.${"0".repeat(decimals)}`;
  }
  const parts = parseNumberParts(value);
  const cut = parts.scale - decimals;
  const roundedAbs = roundBigIntHalfEven(parts.digits, cut);
  let text = formatScaledBigInt(parts.sign, roundedAbs, decimals);
  if (stripTrailing && text.includes(".")) {
    text = text.replace(/\.?0+$/, "");
  }
  return text === "-0" ? "0" : text;
}

function floorLog10FromParts(parts) {
  if (parts.digits === 0n) return 0;
  const sigDigits = parts.digits.toString().length;
  return sigDigits - parts.scale - 1;
}

function formatExponential(value, decimals, step) {
  if (value === 0) {
    const zeroMantissa = decimals > 0 ? `0.${"0".repeat(decimals)}` : "0";
    return `${zeroMantissa}e0`;
  }
  const parts = parseNumberParts(value);
  const signPrefix = parts.sign < 0 ? "-" : "";
  const floorLog10 = floorLog10FromParts(parts);
  let exp = step === 1 ? floorLog10 : Math.floor(floorLog10 / step) * step;

  const threshold = step === 1 ? 10n : 1000n;
  const scaledThreshold = threshold * 10n ** BigInt(decimals);

  // Move point left by exp -> newScale = parts.scale + exp
  let cut = parts.scale + exp - decimals;
  let mantissaScaled = roundBigIntHalfEven(parts.digits, cut);
  if (mantissaScaled >= scaledThreshold) {
    exp += step;
    cut = parts.scale + exp - decimals;
    mantissaScaled = roundBigIntHalfEven(parts.digits, cut);
  }
  const mantissaStr = formatScaledBigInt(1, mantissaScaled, decimals);
  return `${signPrefix}${mantissaStr}e${exp}`;
}

export function formatValue(
  value,
  settings = {},
  defaultDecimals = 4,
  trimTrailingZerosInAuto = false
) {
  if (!Number.isFinite(value)) return String(value);
  const clean = value === 0 ? 0 : value;
  const fixDecimals = settings.fixDecimals ?? null;
  const notation = settings.notation ?? "normal";
  const decimals = fixDecimals ?? defaultDecimals;

  if (notation === "scientific") {
    return formatExponential(clean, decimals, 1);
  }
  if (notation === "engineering") {
    return formatExponential(clean, decimals, 3);
  }

  // normal notation
  if (fixDecimals === null) {
    if (trimTrailingZerosInAuto) {
      if (clean !== 0 && (Math.abs(clean) < 1e-4 || Math.abs(clean) >= 1e12)) {
        return formatExponential(clean, 4, 1);
      }
      return roundHalfEvenToString(clean, decimals, true);
    }
    if (clean !== 0 && Math.abs(clean) < 0.00005) {
      return formatExponential(clean, 3, 1);
    }
    if (Math.abs(clean) >= 1e12) {
      return formatExponential(clean, 4, 1);
    }
    return roundHalfEvenToString(clean, decimals, false);
  }

  if (Math.abs(clean) >= 1e15) {
    return formatExponential(clean, decimals, 1);
  }
  return roundHalfEvenToString(clean, decimals, false);
}

export function formatPercent(probability, settings = {}) {
  const pct = probability * 100.0;
  const fixDecimals = settings.fixDecimals ?? null;
  const decimals = fixDecimals ?? 2;
  const notation = settings.notation ?? "normal";

  if (notation === "scientific") {
    return `${formatExponential(pct, decimals, 1)}%`;
  }
  if (notation === "engineering") {
    return `${formatExponential(pct, decimals, 3)}%`;
  }
  return `${roundHalfEvenToString(pct, decimals, false)}%`;
}
