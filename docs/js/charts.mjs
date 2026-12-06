let gradientSeq = 0;

function svgEl(tag, attrs = {}) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) {
      el.setAttribute(k, String(v));
    }
  }
  return el;
}

/**
 * Renders either DiscreteBars or ContinuousCurve into a host container element.
 * Mirrors DistributionChart.kt colors, geometry, dashed mean line, and legend.
 */
export function renderDistributionChart(container, chartData, strings, formatAxisValue) {
  container.innerHTML = "";
  if (!chartData) return;

  const wrapper = document.createElement("div");
  wrapper.className = "chart-widget";

  const svg = svgEl("svg", {
    viewBox: "0 0 600 228",
    class: "chart-svg",
    role: "img",
    "aria-label": chartData.subtitle || strings.resultChartTitle,
  });

  if (chartData.kind === "discrete") {
    drawDiscreteBars(svg, chartData);
  } else if (chartData.kind === "continuous") {
    drawContinuousCurve(svg, chartData, formatAxisValue);
  }

  wrapper.appendChild(svg);

  if (chartData.subtitle) {
    const sub = document.createElement("p");
    sub.className = "chart-subtitle";
    sub.textContent = chartData.subtitle;
    wrapper.appendChild(sub);
  }

  const legend = document.createElement("div");
  legend.className = "chart-legend";
  legend.appendChild(createLegendItem("legend-dot-target", strings.chartLegendTarget));
  legend.appendChild(createLegendItem("legend-dot-other", strings.chartLegendOther));
  wrapper.appendChild(legend);

  container.appendChild(wrapper);
}

function createLegendItem(dotClass, label) {
  const item = document.createElement("span");
  item.className = "chart-legend-item";
  const dot = document.createElement("span");
  dot.className = `chart-legend-dot ${dotClass}`;
  const txt = document.createElement("span");
  txt.textContent = label;
  item.append(dot, txt);
  return item;
}

function drawDiscreteBars(svg, data) {
  const bars = data.bars || [];
  if (!bars.length) return;

  const W = 600;
  const H = 228;
  const padL = 18;
  const padR = 18;
  const padT = 18;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const baseY = padT + plotH;

  const maxP = Math.max(1e-9, ...bars.map((b) => b.p));
  const step = plotW / Math.max(1, bars.length);
  const barW = Math.max(4, Math.min(34, step * 0.68));

  // Baseline
  svg.appendChild(
    svgEl("line", {
      x1: padL,
      y1: baseY,
      x2: W - padR,
      y2: baseY,
      stroke: "var(--outline)",
      "stroke-width": 1.2,
    })
  );

  // Bars
  bars.forEach((b, idx) => {
    const xCenter = padL + step * (idx + 0.5);
    const barH = Math.max(2, (b.p / maxP) * (plotH - 6));
    const xLeft = xCenter - barW / 2;
    const yTop = baseY - barH;
    const radius = Math.min(4, barW / 3, barH / 2);

    svg.appendChild(
      svgEl("rect", {
        x: xLeft.toFixed(2),
        y: yTop.toFixed(2),
        width: barW.toFixed(2),
        height: barH.toFixed(2),
        rx: radius.toFixed(2),
        fill: b.highlighted ? "var(--secondary)" : "var(--primary)",
        "fill-opacity": b.highlighted ? "0.94" : "0.28",
      })
    );

    const showLabel =
      bars.length <= 16 ||
      idx === 0 ||
      idx === bars.length - 1 ||
      idx === Math.floor(bars.length / 2);

    if (showLabel) {
      const label = svgEl("text", {
        x: xCenter.toFixed(2),
        y: baseY + 18,
        "text-anchor": "middle",
        fill: b.highlighted ? "var(--secondary)" : "var(--on-surface-variant)",
        "font-size": "12",
        "font-weight": b.highlighted ? "700" : "500",
        "font-family": "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
      });
      label.textContent = String(b.k);
      svg.appendChild(label);
    }
  });

  // Mean dashed line
  if (typeof data.meanX === "number" && Number.isFinite(data.meanX)) {
    const firstK = bars[0].k;
    const lastK = bars[bars.length - 1].k;
    if (data.meanX >= firstK - 0.5 && data.meanX <= lastK + 0.5 && lastK >= firstK) {
      const firstCenter = padL + step * 0.5;
      const lastCenter = padL + step * (bars.length - 0.5);
      const frac = lastK === firstK ? 0.5 : (data.meanX - firstK) / (lastK - firstK);
      const meanPx = firstCenter + frac * (lastCenter - firstCenter);

      svg.appendChild(
        svgEl("line", {
          x1: meanPx.toFixed(2),
          y1: padT,
          x2: meanPx.toFixed(2),
          y2: baseY,
          stroke: "var(--tertiary)",
          "stroke-width": 2,
          "stroke-dasharray": "6 5",
        })
      );
    }
  }
}

function drawContinuousCurve(svg, data, formatAxisValue) {
  const sigma = data.sigma;
  if (!(sigma > 0) || !Number.isFinite(data.mu)) return;

  const W = 600;
  const H = 228;
  const padL = 18;
  const padR = 18;
  const padT = 24;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const baseY = padT + plotH;

  const minX = data.mu - 3.6 * sigma;
  const maxX = data.mu + 3.6 * sigma;
  const xRange = maxX - minX;

  const pdf = (x) => {
    const z = (x - data.mu) / sigma;
    return Math.exp(-0.5 * z * z) / (sigma * Math.sqrt(2 * Math.PI));
  };
  const maxY = Math.max(1e-12, pdf(data.mu));
  const mapX = (x) => padL + ((x - minX) / xRange) * plotW;
  const mapY = (y) => baseY - (y / maxY) * (plotH - 6);

  const lo = data.lowerBound === null || data.lowerBound === undefined ? minX : Math.max(minX, data.lowerBound);
  const hi = data.upperBound === null || data.upperBound === undefined ? maxX : Math.min(maxX, data.upperBound);

  // Shaded area gradient
  const gradId = `chart-shade-${++gradientSeq}`;
  const defs = svgEl("defs");
  const grad = svgEl("linearGradient", {
    id: gradId,
    x1: "0",
    y1: "0",
    x2: "0",
    y2: "1",
  });
  grad.appendChild(
    svgEl("stop", {
      offset: "0%",
      "stop-color": "var(--secondary)",
      "stop-opacity": "0.55",
    })
  );
  grad.appendChild(
    svgEl("stop", {
      offset: "100%",
      "stop-color": "var(--secondary)",
      "stop-opacity": "0.14",
    })
  );
  defs.appendChild(grad);
  svg.appendChild(defs);

  if (hi > lo) {
    const shadeSteps = 90;
    const pts = [`${mapX(lo).toFixed(2)},${baseY.toFixed(2)}`];
    for (let i = 0; i <= shadeSteps; i++) {
      const xv = lo + ((hi - lo) * i) / shadeSteps;
      pts.push(`${mapX(xv).toFixed(2)},${mapY(pdf(xv)).toFixed(2)}`);
    }
    pts.push(`${mapX(hi).toFixed(2)},${baseY.toFixed(2)}`);
    svg.appendChild(
      svgEl("path", {
        d: `M ${pts.join(" L ")} Z`,
        fill: `url(#${gradId})`,
      })
    );
  }

  // Baseline
  svg.appendChild(
    svgEl("line", {
      x1: padL,
      y1: baseY,
      x2: W - padR,
      y2: baseY,
      stroke: "var(--outline)",
      "stroke-width": 1.2,
    })
  );

  // Mean dashed line
  const muX = mapX(data.mu);
  svg.appendChild(
    svgEl("line", {
      x1: muX.toFixed(2),
      y1: padT,
      x2: muX.toFixed(2),
      y2: baseY,
      stroke: "var(--outline)",
      "stroke-width": 1.4,
      "stroke-dasharray": "5 5",
    })
  );

  // Bell curve path
  const curveSteps = 140;
  const curvePts = [];
  for (let i = 0; i <= curveSteps; i++) {
    const xv = minX + (xRange * i) / curveSteps;
    curvePts.push(`${mapX(xv).toFixed(2)},${mapY(pdf(xv)).toFixed(2)}`);
  }
  svg.appendChild(
    svgEl("path", {
      d: `M ${curvePts.join(" L ")}`,
      fill: "none",
      stroke: "var(--primary)",
      "stroke-width": 2.8,
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    })
  );

  // Bottom mean label
  const muTxt = svgEl("text", {
    x: muX.toFixed(2),
    y: baseY + 19,
    "text-anchor": "middle",
    fill: "var(--on-surface-variant)",
    "font-size": "12",
    "font-weight": "600",
    "font-family": "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
  });
  muTxt.textContent = `μ=${formatAxisValue(data.mu)}`;
  svg.appendChild(muTxt);

  // Markers
  const markers = (data.markers || []).filter((m) => Number.isFinite(m));
  markers.forEach((m, index) => {
    const mx = Math.max(padL, Math.min(W - padR, mapX(m)));
    const my = mapY(pdf(m));
    svg.appendChild(
      svgEl("line", {
        x1: mx.toFixed(2),
        y1: my.toFixed(2),
        x2: mx.toFixed(2),
        y2: baseY,
        stroke: "var(--tertiary)",
        "stroke-width": 2,
      })
    );
    svg.appendChild(
      svgEl("circle", {
        cx: mx.toFixed(2),
        cy: my.toFixed(2),
        r: 4.5,
        fill: "var(--tertiary)",
      })
    );
    const label = svgEl("text", {
      x: Math.max(padL + 30, Math.min(W - padR - 30, mx)).toFixed(2),
      y: index % 2 === 0 ? 15 : 25,
      "text-anchor": "middle",
      fill: "var(--tertiary)",
      "font-size": "12",
      "font-weight": "700",
      "font-family": "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
    });
    label.textContent = formatAxisValue(m);
    svg.appendChild(label);
  });
}
