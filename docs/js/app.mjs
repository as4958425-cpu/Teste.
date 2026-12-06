import {
  askFollowUpStream,
  buildCalculationContext,
  buildProvenanceSteps,
  generateQuestionWithAi,
  interpretProblem,
} from "./aiClient.mjs";
import { renderDistributionChart } from "./charts.mjs";
import {
  AI_PROVIDERS,
  DISTRIBUTIONS,
  DISTRIBUTION_MAP,
  FIELD_MAP,
  LANGUAGES,
  NOTATIONS,
  TAILS,
  availableCalcTypes,
  createDefaultInputs,
  createDefaultSettings,
  relevantFields,
} from "./models.mjs";
import { formatValue } from "./numberFormatter.mjs";
import {
  CalculationError,
  calcular,
  evaluateBinomialNormalPossibility,
} from "./probabilityEngine.mjs";
import { evaluateAnswer, generateOfflineQuestion } from "./questionGenerator.mjs";
import { stringsFor } from "./strings.mjs";

const SETTINGS_STORAGE_KEY = "probabilidades_web_settings_v1";
const MAX_PDF_BYTES = 15 * 1024 * 1024;
const TABS = ["statement", "calculator", "generator", "about"];

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return createDefaultSettings();
    const parsed = JSON.parse(raw);
    return createDefaultSettings({
      language: ["pt", "en", "es"].includes(parsed.language) ? parsed.language : "pt",
      notation: NOTATIONS.includes(parsed.notation) ? parsed.notation : "normal",
      fixDecimals:
        parsed.fixDecimals === null || parsed.fixDecimals === undefined
          ? null
          : Math.max(0, Math.min(10, Number(parsed.fixDecimals))),
      aiProvider: parsed.aiProvider === "openai" ? "openai" : "gemini",
      customApiKey: typeof parsed.customApiKey === "string" ? parsed.customApiKey : "",
      theme: ["auto", "light", "dark"].includes(parsed.theme) ? parsed.theme : "auto",
    });
  } catch {
    return createDefaultSettings();
  }
}

function saveSettings(settings) {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme || "auto");
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)")?.matches;
    const isDark = theme === "dark" || (theme === "auto" && prefersDark);
    metaTheme.setAttribute("content", isDark ? "#0E1420" : "#2F3E9E");
  }
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function navIconSvg(tab) {
  switch (tab) {
    case "statement":
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8z"></path><path d="M5 19h14"></path></svg>`;
    case "calculator":
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="2"></rect><line x1="8" y1="7" x2="16" y2="7"></line><line x1="8" y1="12" x2="8.01" y2="12"></line><line x1="12" y1="12" x2="12.01" y2="12"></line><line x1="16" y1="12" x2="16.01" y2="12"></line><line x1="8" y1="16" x2="8.01" y2="16"></line><line x1="12" y1="16" x2="12.01" y2="16"></line><line x1="16" y1="16" x2="16.01" y2="16"></line></svg>`;
    case "generator":
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 11l3 3L22 4"></path><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"></path></svg>`;
    case "about":
    default:
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><line x1="12" y1="10" x2="12" y2="16"></line><circle cx="12" cy="7.5" r="0.6" fill="currentColor"></circle></svg>`;
  }
}

const state = {
  settings: loadSettings(),
  activeTab: "statement",
  settingsOpen: false,
  helpOpen: false,
  showApiKey: false,

  // Statement / AI Tab
  statementText: "",
  pdfName: "",
  pdfBase64: null,
  questionSelector: "",
  isInterpreting: false,
  interpretError: null,
  interpretMissingApiKey: false,
  reading: null,
  statementResult: null,
  statementCalcError: null,
  provenanceSteps: [],
  followUpMessages: [],
  followUpInput: "",
  isFollowingUp: false,
  followUpError: null,

  // Calculator Tab
  calcResult: null,
  calcError: null,

  // Shared distribution + calcType + inputs (used by Statement Review + Calculator)
  selectedDistribution: "binomial",
  selectedType: "igual",
  inputs: createDefaultInputs(),

  // Generator Tab
  genMode: "offline", // "offline" | "ai"
  genSelectedTopic: null, // null = random
  genQuestion: null,
  isGeneratingQuestion: false,
  genError: null,
  genMissingApiKey: false,
  genAnswerInput: "",
  genEvaluation: null,
  genShowHint: false,
  genShowSolution: false,
  genAnsweredCount: 0,
  genCorrectCount: 0,
  genScoredQuestionId: null,
};

let interpretAbort = null;
let followUpAbort = null;
let generateAbort = null;

function cancelAllAi() {
  if (interpretAbort) {
    interpretAbort.abort();
    interpretAbort = null;
  }
  if (followUpAbort) {
    followUpAbort.abort();
    followUpAbort = null;
  }
  if (generateAbort) {
    generateAbort.abort();
    generateAbort = null;
  }
  state.isInterpreting = false;
  state.isFollowingUp = false;
  state.isGeneratingQuestion = false;
}

function S() {
  return stringsFor(state.settings.language);
}

function updateSettings(patch) {
  const prevLang = state.settings.language;
  state.settings = createDefaultSettings({ ...state.settings, ...patch });
  saveSettings(state.settings);
  applyTheme(state.settings.theme);
  document.documentElement.lang =
    state.settings.language === "en" ? "en" : state.settings.language === "es" ? "es" : "pt-BR";

  // Refresh provenance & computed results if present
  if (state.reading) {
    state.provenanceSteps = buildProvenanceSteps({
      activeTab: "statement",
      reading: state.reading,
      selectedDistribution: state.selectedDistribution,
      selectedType: state.selectedType,
      inputs: state.inputs,
      settings: state.settings,
    });
  }
  if (state.statementResult) {
    try {
      state.statementResult = calcular(
        state.selectedDistribution,
        state.selectedType,
        state.inputs,
        state.settings
      );
    } catch {
      // keep existing
    }
  }
  if (state.calcResult) {
    try {
      state.calcResult = calcular(
        state.selectedDistribution,
        state.selectedType,
        state.inputs,
        state.settings
      );
    } catch {
      // keep existing
    }
  }
  if (state.genQuestion) {
    if (prevLang !== state.settings.language && state.genQuestion.source === "offline") {
      // Keep statement or recompute current result formatting under new settings
    }
    try {
      const updatedRes = calcular(
        state.genQuestion.topic,
        state.genQuestion.calculationType,
        state.genQuestion.inputs,
        state.settings
      );
      state.genQuestion = { ...state.genQuestion, result: updatedRes };
      if (state.genEvaluation) {
        state.genEvaluation = evaluateAnswer(state.genAnswerInput, state.genQuestion, state.settings);
      }
    } catch {
      // ignore
    }
  }
}

function selectDistribution(distKey) {
  state.selectedDistribution = distKey;
  const allowed = availableCalcTypes(distKey);
  if (!allowed.includes(state.selectedType)) {
    state.selectedType = allowed[0];
  }
  if (state.activeTab === "calculator") {
    state.calcResult = null;
    state.calcError = null;
  } else if (state.activeTab === "statement") {
    state.statementResult = null;
    state.statementCalcError = null;
    state.provenanceSteps = buildProvenanceSteps({
      activeTab: "statement",
      reading: state.reading,
      selectedDistribution: state.selectedDistribution,
      selectedType: state.selectedType,
      inputs: state.inputs,
      settings: state.settings,
    });
  }
  renderMain();
}

function selectCalcType(calcType) {
  state.selectedType = calcType;
  if (state.activeTab === "calculator") {
    state.calcResult = null;
    state.calcError = null;
  } else if (state.activeTab === "statement") {
    state.statementResult = null;
    state.statementCalcError = null;
    state.provenanceSteps = buildProvenanceSteps({
      activeTab: "statement",
      reading: state.reading,
      selectedDistribution: state.selectedDistribution,
      selectedType: state.selectedType,
      inputs: state.inputs,
      settings: state.settings,
    });
  }
  renderMain();
}

function renderNav() {
  const s = S();
  const labels = {
    statement: s.tabStatement,
    calculator: s.tabCalculator,
    generator: s.tabGenerator,
    about: s.tabAbout,
  };

  const rail = document.getElementById("nav-rail");
  const bottom = document.getElementById("bottom-nav");

  const html = TABS.map(
    (tab) => `
      <button
        type="button"
        class="nav-item ${state.activeTab === tab ? "active" : ""}"
        data-nav-tab="${tab}"
        aria-current="${state.activeTab === tab ? "page" : "false"}"
      >
        ${navIconSvg(tab)}
        <span>${escapeHtml(labels[tab])}</span>
      </button>
    `
  ).join("");

  rail.innerHTML = html;
  bottom.innerHTML = html;

  for (const btn of document.querySelectorAll("[data-nav-tab]")) {
    btn.addEventListener("click", () => {
      const target = btn.getAttribute("data-nav-tab");
      if (target && target !== state.activeTab) {
        cancelAllAi();
        state.activeTab = target;
        renderAll();
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    });
  }
}

function renderTopBar() {
  const s = S();
  document.getElementById("top-title").textContent = s.appName;
  document.getElementById("top-subtitle").textContent = s.appSubtitle;
  document.getElementById("btn-open-settings").setAttribute("aria-label", s.cdOpenSettings);
  document.getElementById("btn-close-settings").setAttribute("aria-label", s.cdCloseSettings);
  document.getElementById("btn-open-help").setAttribute("aria-label", s.cdHelp);
  document.getElementById("btn-close-help").textContent = s.helpClose;
  document.getElementById("btn-close-help-x").setAttribute("aria-label", s.helpClose);
}

function renderSettingsDrawer() {
  const overlay = document.getElementById("settings-overlay");
  overlay.classList.toggle("hidden", !state.settingsOpen);
  if (!state.settingsOpen) return;

  const s = S();
  document.getElementById("settings-heading").textContent = s.settingsTitle;
  document.getElementById("settings-subheading").textContent = s.settingsSubtitle;

  const sampleDecimal = formatValue(0.171875, state.settings, 4);
  const sampleRoundA = formatValue(0.125, state.settings, 2);
  const sampleRoundB = formatValue(0.135, state.settings, 2);

  const fixButtons = [
    `<button type="button" class="chip-btn ${state.settings.fixDecimals === null ? "active" : ""}" data-fix="auto">${escapeHtml(s.settingsFixAuto)}</button>`,
    ...Array.from({ length: 11 }, (_, i) => {
      const active = state.settings.fixDecimals === i ? "active" : "";
      return `<button type="button" class="chip-btn mono ${active}" data-fix="${i}">${i}</button>`;
    }),
  ].join("");

  const apiPlaceholder =
    state.settings.aiProvider === "openai" ? s.settingsApiKeyHintOpenAi : s.settingsApiKeyHintGemini;

  const body = document.getElementById("settings-body");
  body.innerHTML = `
    <div class="card-subtle stack-sm">
      <div class="card-title">${escapeHtml(s.settingsLanguage)}</div>
      <p class="small muted" style="margin:0">${escapeHtml(s.settingsLanguageDesc)}</p>
      <div class="segmented">
        ${LANGUAGES.map(
          (l) => `
          <button type="button" class="seg-btn ${state.settings.language === l.code ? "active" : ""}" data-lang="${l.code}">
            ${escapeHtml(l.label)}
          </button>
        `
        ).join("")}
      </div>
    </div>

    <div class="card-subtle stack-sm">
      <div class="card-title">${escapeHtml(s.settingsTheme)}</div>
      <div class="segmented">
        ${[
          ["auto", s.settingsThemeAuto],
          ["light", s.settingsThemeLight],
          ["dark", s.settingsThemeDark],
        ]
          .map(
            ([val, label]) => `
          <button type="button" class="seg-btn ${state.settings.theme === val ? "active" : ""}" data-theme-choice="${val}">
            ${escapeHtml(label)}
          </button>
        `
          )
          .join("")}
      </div>
    </div>

    <div class="card-subtle stack-sm">
      <div class="card-title">${escapeHtml(s.settingsNotation)}</div>
      <p class="small muted" style="margin:0">${escapeHtml(s.settingsNotationDesc)}</p>
      <div class="chips-wrap">
        ${NOTATIONS.map((n) => {
          const label =
            n === "scientific"
              ? s.notationScientific
              : n === "engineering"
                ? s.notationEngineering
                : s.notationNormal;
          return `<button type="button" class="chip-btn ${state.settings.notation === n ? "active" : ""}" data-notation="${n}">${escapeHtml(label)}</button>`;
        }).join("")}
      </div>
      <div class="small muted">${escapeHtml(s.settingsPreviewLabel)}: <strong class="mono">0,171875 → ${escapeHtml(sampleDecimal)}</strong></div>
    </div>

    <div class="card-subtle stack-sm">
      <div class="card-title">${escapeHtml(s.settingsFix)}</div>
      <p class="small muted" style="margin:0">${escapeHtml(s.settingsFixRuleNote)}</p>
      <div class="chips-wrap">${fixButtons}</div>
      <div class="small muted mono">0,125 → ${escapeHtml(sampleRoundA)} · 0,135 → ${escapeHtml(sampleRoundB)}</div>
    </div>

    <div class="card-subtle stack-sm">
      <div class="card-title">${escapeHtml(s.settingsApiKeyTitle)}</div>
      <p class="small muted" style="margin:0">${escapeHtml(s.settingsApiKeyDesc)}</p>
      <div class="field">
        <span class="field-label">${escapeHtml(s.settingsApiProvider)}</span>
        <div class="segmented">
          ${AI_PROVIDERS.map(
            (p) => `
            <button type="button" class="seg-btn ${state.settings.aiProvider === p.key ? "active" : ""}" data-provider="${p.key}">
              ${escapeHtml(p.label)}
            </button>
          `
          ).join("")}
        </div>
      </div>

      <label class="field">
        <span class="field-label">${escapeHtml(s.settingsApiKeyLabel)}</span>
        <div class="input-row">
          <input
            id="settings-api-key-input"
            class="input mono"
            type="${state.showApiKey ? "text" : "password"}"
            value="${escapeHtml(state.settings.customApiKey)}"
            placeholder="${escapeHtml(apiPlaceholder)}"
            autocomplete="off"
            spellcheck="false"
          >
          <button
            id="btn-toggle-api-visibility"
            type="button"
            class="input-trailing-btn"
            aria-label="${escapeHtml(state.showApiKey ? s.cdHideApiKey : s.cdShowApiKey)}"
          >
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              ${
                state.showApiKey
                  ? `<path d="M17.94 17.94A10.94 10.94 0 0 1 12 20C5 20 1 12 1 12a21.8 21.8 0 0 1 5.06-6.94"></path><line x1="1" y1="1" x2="23" y2="23"></line>`
                  : `<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle>`
              }
            </svg>
          </button>
        </div>
      </label>

      <div class="row-between">
        <span class="small muted">${escapeHtml(s.settingsApiKeySavedNote)}</span>
        <button id="btn-clear-api-key" type="button" class="btn btn-text btn-sm">${escapeHtml(s.settingsApiKeyClear)}</button>
      </div>
    </div>
  `;

  body.querySelectorAll("[data-lang]").forEach((btn) => {
    btn.addEventListener("click", () => {
      updateSettings({ language: btn.getAttribute("data-lang") });
      renderAll();
    });
  });

  body.querySelectorAll("[data-theme-choice]").forEach((btn) => {
    btn.addEventListener("click", () => {
      updateSettings({ theme: btn.getAttribute("data-theme-choice") });
      renderSettingsDrawer();
    });
  });

  body.querySelectorAll("[data-notation]").forEach((btn) => {
    btn.addEventListener("click", () => {
      updateSettings({ notation: btn.getAttribute("data-notation") });
      renderAll();
    });
  });

  body.querySelectorAll("[data-fix]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const raw = btn.getAttribute("data-fix");
      updateSettings({ fixDecimals: raw === "auto" ? null : Number(raw) });
      renderAll();
    });
  });

  body.querySelectorAll("[data-provider]").forEach((btn) => {
    btn.addEventListener("click", () => {
      updateSettings({ aiProvider: btn.getAttribute("data-provider") });
      renderSettingsDrawer();
    });
  });

  const apiInput = document.getElementById("settings-api-key-input");
  apiInput.addEventListener("input", () => {
    updateSettings({ customApiKey: apiInput.value });
  });

  document.getElementById("btn-toggle-api-visibility").addEventListener("click", () => {
    state.showApiKey = !state.showApiKey;
    renderSettingsDrawer();
  });

  document.getElementById("btn-clear-api-key").addEventListener("click", () => {
    updateSettings({ customApiKey: "" });
    renderSettingsDrawer();
  });
}

function renderHelpModal() {
  const overlay = document.getElementById("help-overlay");
  overlay.classList.toggle("hidden", !state.helpOpen);
  if (!state.helpOpen) return;

  const s = S();
  document.getElementById("help-heading").textContent = s.helpTitle;
  const body = document.getElementById("help-body");
  body.innerHTML = `
    <div class="card-primary" style="padding:14px 16px">
      <p class="small" style="margin:0; font-weight:600">${escapeHtml(s.helpInputTip)}</p>
    </div>
    ${DISTRIBUTIONS.map(
      (d) => `
      <div class="card-subtle stack-sm" style="padding:13px 15px">
        <div class="row-between">
          <strong>${escapeHtml(s.distNames[d.key])}</strong>
          <span class="badge badge-primary mono">${escapeHtml(d.formulaSummary)}</span>
        </div>
        <p class="small muted" style="margin:0">${escapeHtml(s.distDescriptions[d.key])}</p>
      </div>
    `
    ).join("")}
  `;
}

function buildParametersFormHtml() {
  const s = S();
  const fields = relevantFields(state.selectedDistribution, state.selectedType);
  const textInputs = [];
  const boolInputs = [];
  let hasTail = false;

  for (const key of fields) {
    if (key === "cauda") {
      hasTail = true;
    } else if (FIELD_MAP[key]?.isBoolean) {
      boolInputs.push(key);
    } else {
      textInputs.push(key);
    }
  }

  const textHtml = `
    <div class="fields-grid fields-grid-2">
      ${textInputs
        .map((key) => {
          const meta = FIELD_MAP[key];
          return `
            <label class="field">
              <span class="field-label">${escapeHtml(s.fieldLabels[key] || key)}</span>
              <input
                class="input mono"
                type="text"
                inputmode="${meta?.inputMode || "text"}"
                data-param-field="${key}"
                value="${escapeHtml(state.inputs[key] ?? "")}"
                placeholder="${escapeHtml(s.fieldPlaceholders[key] || "")}"
              >
            </label>
          `;
        })
        .join("")}
    </div>
  `;

  const tailHtml = hasTail
    ? `
      <div class="field">
        <span class="field-label">${escapeHtml(s.fieldLabels.cauda)}</span>
        <div class="segmented">
          ${TAILS.map(
            (tail) => `
            <button
              type="button"
              class="seg-btn ${state.inputs.cauda === tail ? "active" : ""}"
              data-tail-choice="${tail}"
            >
              ${escapeHtml(s.tailNames[tail])}
            </button>
          `
          ).join("")}
        </div>
      </div>
    `
    : "";

  const boolHtml = boolInputs.length
    ? `
      <div class="stack-sm">
        ${boolInputs
          .map(
            (key) => `
          <label class="checkbox-row">
            <input type="checkbox" data-bool-field="${key}" ${state.inputs[key] ? "checked" : ""}>
            <span class="small">${escapeHtml(s.fieldLabels[key] || key)}</span>
          </label>
        `
          )
          .join("")}
      </div>
    `
    : "";

  return `${textHtml}${tailHtml}${boolHtml}`;
}

function buildBinomialNormalCheckHtml() {
  if (state.selectedDistribution !== "binomial_normal") return "";
  const s = S();
  const check = evaluateBinomialNormalPossibility(
    state.inputs.n,
    state.inputs.p,
    state.settings.language
  );

  if (!check) {
    return `
      <div class="card-subtle stack-sm">
        <div class="card-title">${escapeHtml(s.bnCheckTitle)}</div>
        <p class="small muted" style="margin:0">${escapeHtml(s.bnCheckRule)}</p>
      </div>
    `;
  }

  const fmt = (v) => formatValue(v, state.settings, 4);
  let cardClass = "card-secondary";
  let badgeClass = "badge-secondary";
  let statusText = s.bnCheckPossible;
  let noteText = s.bnCheckPossibleStrictNote;

  if (check.isStrictOk) {
    cardClass = "card-tertiary";
    badgeClass = "badge-tertiary";
    statusText = s.bnCheckPossibleGood;
    noteText = "";
  } else if (!check.isPossible) {
    cardClass = "card-error";
    badgeClass = "badge-error";
    statusText = s.bnCheckNotPossible;
    noteText = check.poissonTip ? s.bnCheckNotPossiblePoissonHint : s.bnCheckNotPossibleHint;
  }

  return `
    <div id="bn-check-card" class="${cardClass} stack-sm">
      <div class="row-between">
        <div>
          <div class="card-title">${escapeHtml(s.bnCheckTitle)}</div>
          <div class="small" style="opacity:0.86">${escapeHtml(s.bnCheckRule)}</div>
        </div>
        <span class="badge ${badgeClass}">${escapeHtml(statusText)}</span>
      </div>
      <div class="bn-grid">
        <div class="bn-stat">
          <div class="bn-stat-label">np</div>
          <div class="bn-stat-value mono">${escapeHtml(fmt(check.np))} ${check.npOk ? "✓" : "✗"}</div>
        </div>
        <div class="bn-stat">
          <div class="bn-stat-label">n(1-p)</div>
          <div class="bn-stat-value mono">${escapeHtml(fmt(check.nq))} ${check.nqOk ? "✓" : "✗"}</div>
        </div>
        <div class="bn-stat">
          <div class="bn-stat-label">σ² = np(1-p)</div>
          <div class="bn-stat-value mono">${escapeHtml(fmt(check.npq))}</div>
        </div>
      </div>
      ${noteText ? `<p class="small" style="margin:0">${escapeHtml(noteText)}</p>` : ""}
      ${
        !check.isPossible
          ? `<div><button id="btn-switch-exact-binomial" type="button" class="btn btn-outlined btn-sm">${escapeHtml(s.bnCheckSwitchExact)}</button></div>`
          : ""
      }
    </div>
  `;
}

function buildModelAndParamsCardHtml({ isReview = false, includeClear = false } = {}) {
  const s = S();
  const allowedTypes = availableCalcTypes(state.selectedDistribution);

  return `
    <div class="card stack">
      <div class="field">
        <span class="field-label">${escapeHtml(s.labelDistribution)}</span>
        <div class="chips-wrap">
          ${DISTRIBUTIONS.map(
            (d) => `
            <button
              type="button"
              class="chip-btn ${state.selectedDistribution === d.key ? "active" : ""}"
              data-dist-choice="${d.key}"
            >
              ${escapeHtml(s.distNames[d.key])}
            </button>
          `
          ).join("")}
        </div>
      </div>

      <div id="bn-check-host">${buildBinomialNormalCheckHtml()}</div>

      <div class="field">
        <span class="field-label">${escapeHtml(s.labelCalcType)}</span>
        <div class="chips-wrap">
          ${allowedTypes
            .map(
              (type) => `
            <button
              type="button"
              class="chip-btn ${state.selectedType === type ? "active" : ""}"
              data-type-choice="${type}"
            >
              ${escapeHtml(s.typeNames[type])}
            </button>
          `
            )
            .join("")}
        </div>
      </div>

      <div class="divider"></div>

      <div class="field">
        <span class="field-label">${escapeHtml(s.labelParameters)}</span>
        <div id="params-form-host">${buildParametersFormHtml()}</div>
      </div>

      <div class="row-wrap" style="padding-top:4px">
        <button id="btn-run-calculate" type="button" class="btn btn-primary" style="flex:1 1 200px">
          ${escapeHtml(isReview ? s.buttonConfirmCalculate : s.buttonCalculate)}
        </button>
        ${
          includeClear
            ? `<button id="btn-clear-calc" type="button" class="btn btn-outlined">${escapeHtml(s.buttonClear)}</button>`
            : ""
        }
      </div>
    </div>
  `;
}

function buildResultSectionHtml(result, { provenanceSteps = [], chartId = "result-chart", showOriginCard = false } = {}) {
  if (!result) return "";
  const s = S();
  const highlighted = result.probabilities.find((p) => p.isHighlighted);
  const heroPrimary = highlighted ? `${highlighted.label} = ${highlighted.decimal}` : result.mainAnswer;
  const heroSecondary = highlighted ? highlighted.percentage : "";

  return `
    <div class="stack">
      <div class="card-primary">
        <div class="hero-caption">${escapeHtml(result.title)}</div>
        <div class="muted small" style="color:inherit;opacity:0.85;margin-top:2px">${escapeHtml(result.parametersSummary)}</div>
        <div class="hero-value mono">${escapeHtml(heroPrimary)}</div>
        ${heroSecondary ? `<div class="hero-alt mono">${escapeHtml(heroSecondary)}</div>` : ""}
      </div>

      ${result.warnings
        .map(
          (w) => `
        <div class="card-secondary">
          <div class="small" style="font-weight:600">⚠ ${escapeHtml(w)}</div>
        </div>
      `
        )
        .join("")}

      ${
        result.chartData
          ? `
        <div class="card stack-sm">
          <div class="card-title">${escapeHtml(s.resultChartTitle)}</div>
          <div id="${chartId}"></div>
        </div>
      `
          : ""
      }

      ${
        showOriginCard && provenanceSteps.length > 0
          ? `
        <div class="card stack-sm">
          <div class="card-title">${escapeHtml(s.resultOriginTitle)}</div>
          <div class="step-list">
            ${provenanceSteps
              .map(
                (st) => `
              <div>
                <div class="small" style="font-weight:700">${escapeHtml(st.title)}</div>
                ${st.lines.map((line) => `<div class="small muted">${escapeHtml(line)}</div>`).join("")}
              </div>
            `
              )
              .join("")}
          </div>
        </div>
      `
          : ""
      }

      ${
        result.steps.length > 0
          ? `
        <div class="card stack-sm">
          <div class="card-title">${escapeHtml(s.resultStepsTitle)}</div>
          <div class="step-list">
            ${result.steps
              .map((st, idx) => {
                const heading = st.title.replace(/^\d+\.\s*/, "");
                return `
                  <div class="step-item">
                    <span class="step-badge">${idx + 1}</span>
                    <div class="stack-sm" style="gap:3px;flex:1;min-width:0">
                      <strong class="small" style="color:var(--on-surface)">${escapeHtml(heading)}</strong>
                      ${st.lines.map((line) => `<div class="step-text muted">${escapeHtml(line)}</div>`).join("")}
                    </div>
                  </div>
                `;
              })
              .join("")}
          </div>
        </div>
      `
          : ""
      }

      ${
        result.probabilities.length > 0 || result.measures.length > 0
          ? `
        <div class="card stack">
          <div class="card-title">${escapeHtml(s.resultSummaryTitle)}</div>
          ${
            result.probabilities.length > 0
              ? `
            <div class="table-scroll">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>${escapeHtml(s.resultProbCol)}</th>
                    <th class="num">${escapeHtml(s.resultDecCol)}</th>
                    <th class="num">${escapeHtml(s.resultPctCol)}</th>
                  </tr>
                </thead>
                <tbody>
                  ${result.probabilities
                    .map(
                      (row) => `
                    <tr style="${row.isHighlighted ? "background:var(--primary-container);color:var(--on-primary-container);font-weight:700;" : ""}">
                      <td class="mono">${escapeHtml(row.label)}</td>
                      <td class="num">${escapeHtml(row.decimal)}</td>
                      <td class="num">${escapeHtml(row.percentage)}</td>
                    </tr>
                  `
                    )
                    .join("")}
                </tbody>
              </table>
            </div>
          `
              : ""
          }
          ${
            result.measures.length > 0
              ? `
            <div class="stack-sm">
              <div class="small muted" style="font-weight:700">${escapeHtml(s.resultMeasuresTitle)}</div>
              <div class="table-scroll">
                <table class="data-table">
                  <tbody>
                    ${result.measures
                      .map(
                        (m) => `
                      <tr>
                        <td>${escapeHtml(m.label)}</td>
                        <td class="num">${escapeHtml(m.value)}</td>
                      </tr>
                    `
                      )
                      .join("")}
                  </tbody>
                </table>
              </div>
            </div>
          `
              : ""
          }
        </div>
      `
          : ""
      }
    </div>
  `;
}

function hydrateResultCharts(result, chartId = "result-chart") {
  if (!result || !result.chartData) return;
  const host = document.getElementById(chartId);
  if (!host) return;
  const s = S();
  renderDistributionChart(host, result.chartData, s, (val) => formatValue(val, state.settings, 3));
}

function bindCalculatorFormEvents(onCalculate) {
  const main = document.getElementById("main-content");

  main.querySelectorAll("[data-dist-choice]").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectDistribution(btn.getAttribute("data-dist-choice"));
    });
  });

  main.querySelectorAll("[data-type-choice]").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectCalcType(btn.getAttribute("data-type-choice"));
    });
  });

  main.querySelectorAll("[data-param-field]").forEach((input) => {
    input.addEventListener("input", () => {
      const key = input.getAttribute("data-param-field");
      state.inputs[key] = input.value;
      if (state.selectedDistribution === "binomial_normal" && (key === "n" || key === "p")) {
        const host = document.getElementById("bn-check-host");
        if (host) {
          host.innerHTML = buildBinomialNormalCheckHtml();
          bindSwitchExactButton();
        }
      }
    });
  });

  main.querySelectorAll("[data-bool-field]").forEach((chk) => {
    chk.addEventListener("change", () => {
      const key = chk.getAttribute("data-bool-field");
      state.inputs[key] = chk.checked;
    });
  });

  main.querySelectorAll("[data-tail-choice]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.inputs.cauda = btn.getAttribute("data-tail-choice");
      main.querySelectorAll("[data-tail-choice]").forEach((other) => {
        other.classList.toggle("active", other === btn);
      });
    });
  });

  bindSwitchExactButton();

  const calcBtn = document.getElementById("btn-run-calculate");
  if (calcBtn) {
    calcBtn.addEventListener("click", onCalculate);
  }
}

function bindSwitchExactButton() {
  const switchBtn = document.getElementById("btn-switch-exact-binomial");
  if (switchBtn) {
    switchBtn.addEventListener("click", () => {
      selectDistribution("binomial");
    });
  }
}

// ---------------- TAB 1: STATEMENT + AI ----------------

function renderStatementTab(main) {
  const s = S();

  const readingHtml = state.reading
    ? `
      <div class="card-tertiary stack-sm">
        <div class="row-between">
          <span class="badge badge-tertiary">${escapeHtml(s.reviewHeader)}</span>
          <button id="btn-cancel-review" type="button" class="btn btn-text btn-sm">${escapeHtml(s.buttonCancel)}</button>
        </div>
        ${
          state.reading.statementRead
            ? `<div><div class="small muted" style="font-weight:700">${escapeHtml(s.reviewQuestionRead)}</div><div class="small">${escapeHtml(state.reading.statementRead)}</div></div>`
            : ""
        }
        <div>
          <div class="small muted" style="font-weight:700">${escapeHtml(s.reviewModel)}</div>
          <div class="small" style="font-weight:700">${escapeHtml(s.distNames[state.reading.distribution] || state.reading.distribution)}</div>
        </div>
        ${
          state.reading.question
            ? `<div><div class="small muted" style="font-weight:700">${escapeHtml(s.reviewAsked)}</div><div class="small">${escapeHtml(state.reading.question)}</div></div>`
            : ""
        }
        ${
          state.reading.unit
            ? `<div><div class="small muted" style="font-weight:700">${escapeHtml(s.reviewUnit)}</div><div class="small">${escapeHtml(state.reading.unit)}</div></div>`
            : ""
        }
        ${
          state.reading.justificationAndAlerts
            ? `<div><div class="small muted" style="font-weight:700">${escapeHtml(s.reviewJustification)}</div><div class="small">${escapeHtml(state.reading.justificationAndAlerts)}</div></div>`
            : ""
        }
        ${
          state.reading.whyModel
            ? `<div><div class="small muted" style="font-weight:700">${escapeHtml(s.reviewWhyModel)}</div><div class="small">${escapeHtml(state.reading.whyModel)}</div></div>`
            : ""
        }
        ${
          state.reading.whyType
            ? `<div><div class="small muted" style="font-weight:700">${escapeHtml(s.reviewWhyType)}</div><div class="small">${escapeHtml(state.reading.whyType)}</div></div>`
            : ""
        }
        ${
          state.reading.alternativeInterpretations.length > 0
            ? `
          <div>
            <div class="small muted" style="font-weight:700">${escapeHtml(s.reviewAmbiguous)}</div>
            ${state.reading.alternativeInterpretations
              .map((alt) => `<div class="small">• ${escapeHtml(alt)}</div>`)
              .join("")}
          </div>
        `
            : ""
        }
        ${
          state.reading.dataOrigins.length > 0
            ? `
          <div class="stack-sm">
            <div class="small muted" style="font-weight:700">${escapeHtml(s.reviewDataOrigin)}</div>
            ${state.reading.dataOrigins
              .map(
                (item) => `
              <div style="padding-left:10px;border-left:2px solid var(--tertiary)">
                <div class="small" style="font-weight:700">${escapeHtml(s.fieldLabels[item.field] || item.field)}</div>
                ${item.quote ? `<div class="small">${escapeHtml(s.reviewQuotePrefix)}: “${escapeHtml(item.quote)}”</div>` : ""}
                ${!item.verified ? `<div class="small" style="color:var(--error);font-weight:600">⚠ ${escapeHtml(s.reviewUnverifiedQuote)}</div>` : ""}
                <div class="small muted">${escapeHtml(s.reviewWhyPrefix)}: ${escapeHtml(item.explanation)}</div>
              </div>
            `
              )
              .join("")}
          </div>
        `
            : ""
        }
      </div>

      ${buildModelAndParamsCardHtml({ isReview: true, includeClear: false })}
    `
    : "";

  const followUpHtml = state.statementResult
    ? `
      <div class="card stack">
        <div>
          <div class="card-title">${escapeHtml(s.followUpTitle)}</div>
          <p class="small muted" style="margin:2px 0 0">${escapeHtml(s.followUpSubtitle)}</p>
        </div>

        <div class="chips-wrap">
          ${s.followUpSuggestions
            .map(
              (sug) => `
            <button type="button" class="chip-btn" data-followup-suggestion="${escapeHtml(sug)}">
              ${escapeHtml(sug)}
            </button>
          `
            )
            .join("")}
        </div>

        ${
          state.followUpMessages.length > 0
            ? `
          <div id="followup-chat-list" class="stack-sm">
            ${state.followUpMessages
              .map(
                (msg) => `
              <div class="chat-bubble ${msg.isUser ? "chat-bubble-user" : "chat-bubble-assistant"}">
                ${escapeHtml(msg.text || (state.isFollowingUp && !msg.isUser ? s.followUpThinking : ""))}
              </div>
            `
              )
              .join("")}
          </div>
        `
            : ""
        }

        ${
          state.followUpError
            ? `<div class="card-error"><div class="small">${escapeHtml(state.followUpError)}</div></div>`
            : ""
        }

        <div class="row" style="align-items:flex-end">
          <input
            id="followup-input"
            class="input"
            type="text"
            value="${escapeHtml(state.followUpInput)}"
            placeholder="${escapeHtml(s.followUpPlaceholder)}"
            ${state.isFollowingUp ? "disabled" : ""}
          >
          <button
            id="btn-send-followup"
            type="button"
            class="btn btn-primary"
            ${state.isFollowingUp ? "disabled" : ""}
          >
            ${state.isFollowingUp ? `<span class="spinner"></span>` : escapeHtml(s.followUpSend)}
          </button>
        </div>
      </div>
    `
    : "";

  main.innerHTML = `
    <div>
      <h2 class="section-title">${escapeHtml(s.sectionStatementTitle)}</h2>
      <p class="section-subtitle">${escapeHtml(s.sectionStatementSubtitle)}</p>
    </div>

    <div class="card stack">
      <div class="field">
        <div class="row-between">
          <span class="field-label">${escapeHtml(s.labelStatement)}</span>
          ${
            state.statementText
              ? `<button id="btn-clear-statement" type="button" class="btn btn-text btn-sm">${escapeHtml(s.buttonClear)}</button>`
              : ""
          }
        </div>
        <textarea
          id="statement-textarea"
          class="textarea"
          placeholder="${escapeHtml(s.hintStatement)}"
          ${state.pdfBase64 ? "disabled" : ""}
        >${escapeHtml(state.statementText)}</textarea>
      </div>

      <div class="stack-sm">
        <span class="field-label">${escapeHtml(s.labelPdfSection)}</span>
        <div class="file-drop-row">
          <input id="pdf-file-input" type="file" accept="application/pdf,.pdf" class="hidden">
          <button id="btn-choose-pdf" type="button" class="btn btn-outlined btn-sm">${escapeHtml(s.buttonChoosePdf)}</button>
          ${
            state.pdfBase64
              ? `
            <span class="pdf-pill">
              <span>${escapeHtml(state.pdfName)}</span>
              <button id="btn-remove-pdf" type="button" class="btn btn-text btn-sm" style="min-height:28px;padding:0 6px">${escapeHtml(s.buttonRemovePdf)}</button>
            </span>
          `
              : ""
          }
        </div>
        ${
          state.pdfBase64
            ? `
          <label class="field">
            <span class="field-label">${escapeHtml(s.labelPdfQuestion)}</span>
            <input
              id="pdf-question-input"
              class="input"
              type="text"
              value="${escapeHtml(state.questionSelector)}"
              placeholder="${escapeHtml(s.hintPdfQuestion)}"
            >
          </label>
        `
            : ""
        }
      </div>

      <button
        id="btn-interpret-ai"
        type="button"
        class="btn btn-primary btn-full"
        ${state.isInterpreting ? "disabled" : ""}
      >
        ${
          state.isInterpreting
            ? `<span class="spinner"></span><span>${escapeHtml(s.statusInterpreting)}</span>`
            : escapeHtml(s.buttonInterpret)
        }
      </button>
    </div>

    ${
      state.interpretError
        ? `
      <div class="card-error stack-sm">
        <div class="small" style="font-weight:600">${escapeHtml(state.interpretError)}</div>
        <div class="row-wrap">
          ${
            state.interpretMissingApiKey
              ? `<button id="btn-err-open-settings" type="button" class="btn btn-primary btn-sm">${escapeHtml(s.buttonOpenSettingsCta)}</button>`
              : ""
          }
          <button id="btn-err-go-calc" type="button" class="btn btn-outlined btn-sm">${escapeHtml(s.buttonUseCalculatorFallback)}</button>
        </div>
      </div>
    `
        : ""
    }

    ${readingHtml}

    ${
      state.statementCalcError
        ? `<div class="card-error"><div class="small" style="font-weight:600">${escapeHtml(state.statementCalcError)}</div></div>`
        : ""
    }

    ${buildResultSectionHtml(state.statementResult, {
      provenanceSteps: state.provenanceSteps,
      chartId: "statement-result-chart",
      showOriginCard: true,
    })}

    ${followUpHtml}
  `;

  hydrateResultCharts(state.statementResult, "statement-result-chart");

  const stmtBox = document.getElementById("statement-textarea");
  stmtBox.addEventListener("input", () => {
    state.statementText = stmtBox.value;
    state.interpretError = null;
    state.interpretMissingApiKey = false;
  });

  const clearStmtBtn = document.getElementById("btn-clear-statement");
  if (clearStmtBtn) {
    clearStmtBtn.addEventListener("click", () => {
      cancelAllAi();
      state.statementText = "";
      state.reading = null;
      state.statementResult = null;
      state.statementCalcError = null;
      state.interpretError = null;
      state.interpretMissingApiKey = false;
      state.followUpMessages = [];
      state.followUpError = null;
      renderMain();
    });
  }

  const pdfInput = document.getElementById("pdf-file-input");
  document.getElementById("btn-choose-pdf").addEventListener("click", () => {
    pdfInput.click();
  });

  pdfInput.addEventListener("change", async () => {
    const file = pdfInput.files?.[0];
    if (!file) return;
    if (file.size > MAX_PDF_BYTES) {
      state.interpretError = S().errPdfTooLarge;
      state.interpretMissingApiKey = false;
      pdfInput.value = "";
      renderMain();
      return;
    }
    try {
      const buf = await file.arrayBuffer();
      const head = new TextDecoder().decode(buf.slice(0, 1024));
      if (!head.includes("%PDF-")) {
        state.interpretError = S().errPdfInvalid;
        state.interpretMissingApiKey = false;
        pdfInput.value = "";
        renderMain();
        return;
      }
      cancelAllAi();
      state.pdfBase64 = arrayBufferToBase64(buf);
      state.pdfName = file.name || "documento.pdf";
      state.statementText = "";
      state.interpretError = null;
      state.interpretMissingApiKey = false;
      state.reading = null;
      state.statementResult = null;
      state.statementCalcError = null;
      state.followUpMessages = [];
      renderMain();
    } catch {
      state.interpretError = S().errPdfOpen;
      state.interpretMissingApiKey = false;
      renderMain();
    }
  });

  const removePdfBtn = document.getElementById("btn-remove-pdf");
  if (removePdfBtn) {
    removePdfBtn.addEventListener("click", () => {
      cancelAllAi();
      state.pdfBase64 = null;
      state.pdfName = "";
      state.questionSelector = "";
      state.interpretError = null;
      state.interpretMissingApiKey = false;
      renderMain();
    });
  }

  const qInput = document.getElementById("pdf-question-input");
  if (qInput) {
    qInput.addEventListener("input", () => {
      state.questionSelector = qInput.value;
    });
  }

  document.getElementById("btn-interpret-ai").addEventListener("click", runInterpretWithAi);

  const errSettingsBtn = document.getElementById("btn-err-open-settings");
  if (errSettingsBtn) {
    errSettingsBtn.addEventListener("click", () => {
      openSettingsAndFocusKey();
    });
  }

  const errGoCalcBtn = document.getElementById("btn-err-go-calc");
  if (errGoCalcBtn) {
    errGoCalcBtn.addEventListener("click", () => {
      state.activeTab = "calculator";
      renderAll();
    });
  }

  const cancelReviewBtn = document.getElementById("btn-cancel-review");
  if (cancelReviewBtn) {
    cancelReviewBtn.addEventListener("click", () => {
      cancelAllAi();
      state.reading = null;
      state.statementResult = null;
      state.statementCalcError = null;
      state.followUpMessages = [];
      state.followUpError = null;
      renderMain();
    });
  }

  if (state.reading) {
    bindCalculatorFormEvents(() => {
      runStatementCalculation();
    });
  }

  if (state.statementResult) {
    main.querySelectorAll("[data-followup-suggestion]").forEach((btn) => {
      btn.addEventListener("click", () => {
        sendFollowUp(btn.getAttribute("data-followup-suggestion"));
      });
    });

    const fInput = document.getElementById("followup-input");
    fInput.addEventListener("input", () => {
      state.followUpInput = fInput.value;
    });
    fInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        sendFollowUp(state.followUpInput);
      }
    });
    document.getElementById("btn-send-followup").addEventListener("click", () => {
      sendFollowUp(state.followUpInput);
    });
  }
}

async function runInterpretWithAi() {
  if (state.isInterpreting) return;
  const s = S();
  if (!state.pdfBase64 && !state.statementText.trim()) {
    state.interpretError = s.errEmptyInput;
    state.interpretMissingApiKey = false;
    renderMain();
    return;
  }

  cancelAllAi();
  interpretAbort = new AbortController();
  state.isInterpreting = true;
  state.interpretError = null;
  state.interpretMissingApiKey = false;
  state.reading = null;
  state.statementResult = null;
  state.statementCalcError = null;
  state.followUpMessages = [];
  state.followUpError = null;
  renderMain();

  try {
    const reading = await interpretProblem({
      statementText: state.statementText,
      pdfBase64: state.pdfBase64,
      questionSelector: state.questionSelector,
      settings: state.settings,
      signal: interpretAbort.signal,
    });
    state.reading = reading;
    state.selectedDistribution = reading.distribution;
    state.selectedType = reading.calculationType;
    state.inputs = createDefaultInputs(reading.extractedInputs);
    state.provenanceSteps = buildProvenanceSteps({
      activeTab: "statement",
      reading,
      selectedDistribution: state.selectedDistribution,
      selectedType: state.selectedType,
      inputs: state.inputs,
      settings: state.settings,
    });
  } catch (err) {
    if (err?.name === "AbortError") return;
    state.interpretMissingApiKey = Boolean(err?.isMissingApiKey);
    state.interpretError = err?.message || S().errAiFailed;
  } finally {
    state.isInterpreting = false;
    interpretAbort = null;
    renderMain();
  }
}

function runStatementCalculation() {
  state.statementCalcError = null;
  try {
    state.provenanceSteps = buildProvenanceSteps({
      activeTab: "statement",
      reading: state.reading,
      selectedDistribution: state.selectedDistribution,
      selectedType: state.selectedType,
      inputs: state.inputs,
      settings: state.settings,
    });
    state.statementResult = calcular(
      state.selectedDistribution,
      state.selectedType,
      state.inputs,
      state.settings
    );
    state.followUpMessages = [];
    state.followUpError = null;
  } catch (err) {
    state.statementResult = null;
    state.statementCalcError =
      err instanceof CalculationError ? err.message : S().errCalcGeneric;
  }
  renderMain();
}

async function sendFollowUp(rawText) {
  const question = String(rawText ?? "").trim();
  if (!question || state.isFollowingUp || !state.statementResult) return;

  if (followUpAbort) followUpAbort.abort();
  followUpAbort = new AbortController();

  const historySnapshot = [...state.followUpMessages];
  state.followUpMessages.push({ isUser: true, text: question });
  const assistantIdx = state.followUpMessages.length;
  state.followUpMessages.push({ isUser: false, text: "" });
  state.followUpInput = "";
  state.isFollowingUp = true;
  state.followUpError = null;
  renderMain();

  try {
    const context = buildCalculationContext({
      reading: state.reading,
      result: state.statementResult,
    });
    const finalReply = await askFollowUpStream({
      settings: state.settings,
      calculationContext: context,
      history: historySnapshot,
      question,
      signal: followUpAbort.signal,
      onChunk: (accumulated) => {
        state.followUpMessages[assistantIdx].text = accumulated;
        const chatEl = document.getElementById("followup-chat-list");
        if (chatEl && chatEl.children[assistantIdx]) {
          chatEl.children[assistantIdx].textContent = accumulated;
        }
      },
    });
    state.followUpMessages[assistantIdx].text = finalReply;
  } catch (err) {
    if (err?.name === "AbortError") return;
    if (!state.followUpMessages[assistantIdx]?.text) {
      state.followUpMessages.splice(assistantIdx, 1);
    }
    state.followUpError = err?.message || S().errAiFailed;
  } finally {
    state.isFollowingUp = false;
    followUpAbort = null;
    renderMain();
  }
}

// ---------------- TAB 2: CALCULATOR ----------------

function renderCalculatorTab(main) {
  const s = S();
  main.innerHTML = `
    <div>
      <h2 class="section-title">${escapeHtml(s.tabCalculator)}</h2>
      <p class="section-subtitle">${escapeHtml(s.helpInputTip)}</p>
    </div>

    ${buildModelAndParamsCardHtml({ isReview: false, includeClear: true })}

    ${
      state.calcError
        ? `<div class="card-error"><div class="small" style="font-weight:600">${escapeHtml(state.calcError)}</div></div>`
        : ""
    }

    ${buildResultSectionHtml(state.calcResult, {
      chartId: "calc-result-chart",
      showOriginCard: false,
    })}
  `;

  hydrateResultCharts(state.calcResult, "calc-result-chart");

  bindCalculatorFormEvents(() => {
    state.calcError = null;
    try {
      state.calcResult = calcular(
        state.selectedDistribution,
        state.selectedType,
        state.inputs,
        state.settings
      );
    } catch (err) {
      state.calcResult = null;
      state.calcError = err instanceof CalculationError ? err.message : S().errCalcGeneric;
    }
    renderMain();
  });

  const clearBtn = document.getElementById("btn-clear-calc");
  if (clearBtn) {
    clearBtn.addEventListener("click", () => {
      state.inputs = createDefaultInputs();
      state.calcResult = null;
      state.calcError = null;
      renderMain();
    });
  }
}

// ---------------- TAB 3: QUESTION GENERATOR ----------------

function renderGeneratorTab(main) {
  const s = S();
  const q = state.genQuestion;
  const evalRes = state.genEvaluation;
  const shouldRevealTopic =
    q && (state.genSelectedTopic !== null || state.genShowHint || evalRes !== null);

  let feedbackHtml = "";
  if (evalRes) {
    if (evalRes.status === "correct") {
      feedbackHtml = `
        <div class="card-tertiary stack-sm">
          <div class="card-title">✓ ${escapeHtml(s.genCorrectTitle)}</div>
          <div class="small">${escapeHtml(evalRes.feedbackMessage)}</div>
          <div>
            <button id="btn-gen-toggle-solution" type="button" class="btn btn-outlined btn-sm">
              ${escapeHtml(state.genShowSolution ? s.genHideSolutionButton : s.genShowSolutionButton)}
            </button>
          </div>
        </div>
      `;
    } else if (evalRes.status === "incorrect") {
      feedbackHtml = `
        <div class="card-error stack-sm">
          <div class="card-title">✕ ${escapeHtml(s.genIncorrectTitle)}</div>
          <div class="small">${escapeHtml(evalRes.feedbackMessage)}</div>
        </div>
      `;
    } else {
      feedbackHtml = `
        <div class="card-secondary stack-sm">
          <div class="card-title">! ${escapeHtml(s.genInvalidTitle)}</div>
          <div class="small">${escapeHtml(evalRes.feedbackMessage)}</div>
        </div>
      `;
    }
  }

  const showSolution =
    q &&
    ((evalRes && evalRes.status === "incorrect") ||
      (evalRes && evalRes.status === "correct" && state.genShowSolution));

  const questionHtml = q
    ? `
      <div class="question-card stack">
        <div class="row-between">
          <span class="badge ${q.source === "ai" ? "badge-primary" : "badge-secondary"}">
            ${escapeHtml(q.source === "ai" ? s.genModeAi : s.genModeOffline)}
          </span>
          <span class="badge badge-tertiary">
            ${escapeHtml(shouldRevealTopic ? s.distNames[q.topic] || q.topic : s.genTopicRandomShort)}
          </span>
        </div>

        <p class="question-statement">${escapeHtml(q.statement)}</p>

        <div class="row-between">
          <button id="btn-gen-hint" type="button" class="btn btn-text btn-sm">
            ${escapeHtml(state.genShowHint ? s.genHideHint : s.genShowHint)}
          </button>
          <span class="small muted">${escapeHtml(shouldRevealTopic ? s.typeNames[q.calculationType] || "" : "")}</span>
        </div>

        ${
          state.genShowHint && q.hint
            ? `
          <div class="card-primary" style="padding:12px 14px">
            <div class="small">${escapeHtml(q.hint)}</div>
          </div>
        `
            : ""
        }

        <label class="field">
          <span class="field-label">${escapeHtml(q.isProbabilityAnswer ? s.genAnswerLabelProb : s.genAnswerLabelValue)}</span>
          <input
            id="gen-answer-input"
            class="input mono"
            type="text"
            value="${escapeHtml(state.genAnswerInput)}"
            placeholder="${escapeHtml(q.isProbabilityAnswer ? s.genAnswerHintProb : s.genAnswerHintValue)}"
          >
        </label>

        <button id="btn-gen-submit" type="button" class="btn btn-primary btn-full">
          ${escapeHtml(s.genSubmitButton)}
        </button>

        ${feedbackHtml}
      </div>
    `
    : "";

  main.innerHTML = `
    <div class="row-between">
      <div>
        <h2 class="section-title">${escapeHtml(s.genTitle)}</h2>
        <p class="section-subtitle">${escapeHtml(s.genSubtitle)}</p>
      </div>
      <span class="badge badge-primary mono">${escapeHtml(s.genScoreLabel)}: ${state.genCorrectCount}/${state.genAnsweredCount}</span>
    </div>

    <div class="card stack">
      <div class="field">
        <span class="field-label">${escapeHtml(s.genModeLabel)}</span>
        <div class="segmented">
          <button type="button" class="seg-btn ${state.genMode === "offline" ? "active" : ""}" data-gen-mode="offline">
            ${escapeHtml(s.genModeOffline)}
          </button>
          <button type="button" class="seg-btn ${state.genMode === "ai" ? "active" : ""}" data-gen-mode="ai">
            ${escapeHtml(s.genModeAi)}
          </button>
        </div>
      </div>

      <label class="field">
        <span class="field-label">${escapeHtml(s.genTopicLabel)}</span>
        <select id="gen-topic-select" class="select">
          <option value="" ${state.genSelectedTopic === null ? "selected" : ""}>${escapeHtml(s.genTopicRandom)}</option>
          ${DISTRIBUTIONS.map(
            (d) => `
            <option value="${d.key}" ${state.genSelectedTopic === d.key ? "selected" : ""}>
              ${escapeHtml(s.distNames[d.key])}
            </option>
          `
          ).join("")}
        </select>
      </label>

      <button
        id="btn-gen-question"
        type="button"
        class="btn btn-primary btn-full"
        ${state.isGeneratingQuestion ? "disabled" : ""}
      >
        ${
          state.isGeneratingQuestion
            ? `<span class="spinner"></span><span>${escapeHtml(s.genGeneratingAi)}</span>`
            : escapeHtml(q ? s.genNewQuestionButton : s.genGenerateButton)
        }
      </button>
    </div>

    ${
      state.genError
        ? `
      <div class="card-error stack-sm">
        <div class="small" style="font-weight:600">${escapeHtml(state.genError)}</div>
        <div class="row-wrap">
          ${
            state.genMissingApiKey
              ? `<button id="btn-gen-open-settings" type="button" class="btn btn-primary btn-sm">${escapeHtml(s.buttonOpenSettingsCta)}</button>`
              : ""
          }
          <button id="btn-gen-fallback-offline" type="button" class="btn btn-outlined btn-sm">${escapeHtml(s.genTryOfflineButton)}</button>
        </div>
      </div>
    `
        : ""
    }

    ${questionHtml}

    ${
      showSolution
        ? buildResultSectionHtml(q.result, {
            chartId: "generator-result-chart",
            showOriginCard: false,
          })
        : ""
    }
  `;

  if (showSolution) {
    hydrateResultCharts(q.result, "generator-result-chart");
  }

  main.querySelectorAll("[data-gen-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.genMode = btn.getAttribute("data-gen-mode");
      state.genError = null;
      state.genMissingApiKey = false;
      renderMain();
    });
  });

  document.getElementById("gen-topic-select").addEventListener("change", (e) => {
    const val = e.target.value;
    state.genSelectedTopic = val ? val : null;
  });

  document.getElementById("btn-gen-question").addEventListener("click", () => {
    triggerGenerateQuestion(false);
  });

  const genSettingsBtn = document.getElementById("btn-gen-open-settings");
  if (genSettingsBtn) {
    genSettingsBtn.addEventListener("click", () => {
      openSettingsAndFocusKey();
    });
  }

  const genOfflineBtn = document.getElementById("btn-gen-fallback-offline");
  if (genOfflineBtn) {
    genOfflineBtn.addEventListener("click", () => {
      state.genMode = "offline";
      triggerGenerateQuestion(true);
    });
  }

  if (q) {
    document.getElementById("btn-gen-hint").addEventListener("click", () => {
      state.genShowHint = !state.genShowHint;
      renderMain();
    });

    const ansInput = document.getElementById("gen-answer-input");
    ansInput.addEventListener("input", () => {
      state.genAnswerInput = ansInput.value;
    });
    ansInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        submitGeneratorAnswer();
      }
    });

    document.getElementById("btn-gen-submit").addEventListener("click", submitGeneratorAnswer);

    const toggleSolBtn = document.getElementById("btn-gen-toggle-solution");
    if (toggleSolBtn) {
      toggleSolBtn.addEventListener("click", () => {
        state.genShowSolution = !state.genShowSolution;
        renderMain();
      });
    }
  }
}

async function triggerGenerateQuestion(forceOffline) {
  if (state.isGeneratingQuestion) return;
  const useOffline = forceOffline || state.genMode === "offline";

  if (useOffline) {
    try {
      const q = generateOfflineQuestion(state.genSelectedTopic, state.settings);
      state.genQuestion = q;
      state.genAnswerInput = "";
      state.genEvaluation = null;
      state.genShowHint = false;
      state.genShowSolution = false;
      state.genError = null;
      state.genMissingApiKey = false;
    } catch (err) {
      state.genError = err?.message || S().errCalcGeneric;
    }
    renderMain();
    return;
  }

  cancelAllAi();
  generateAbort = new AbortController();
  state.isGeneratingQuestion = true;
  state.genError = null;
  state.genMissingApiKey = false;
  renderMain();

  try {
    const q = await generateQuestionWithAi({
      topicKey: state.genSelectedTopic,
      settings: state.settings,
      signal: generateAbort.signal,
    });
    state.genQuestion = q;
    state.genAnswerInput = "";
    state.genEvaluation = null;
    state.genShowHint = false;
    state.genShowSolution = false;
  } catch (err) {
    if (err?.name === "AbortError") return;
    state.genMissingApiKey = Boolean(err?.isMissingApiKey);
    state.genError = err?.message || S().genErrAiGenerate;
  } finally {
    state.isGeneratingQuestion = false;
    generateAbort = null;
    renderMain();
  }
}

function submitGeneratorAnswer() {
  const q = state.genQuestion;
  if (!q) return;
  const evaluation = evaluateAnswer(state.genAnswerInput, q, state.settings);
  state.genEvaluation = evaluation;
  if (evaluation.status !== "invalid_format" && state.genScoredQuestionId !== q.id) {
    state.genScoredQuestionId = q.id;
    state.genAnsweredCount += 1;
    if (evaluation.status === "correct") {
      state.genCorrectCount += 1;
    }
  }
  if (evaluation.status === "incorrect") {
    state.genShowSolution = true;
  }
  renderMain();
}

// ---------------- TAB 4: ABOUT ----------------

function renderAboutTab(main) {
  const s = S();
  main.innerHTML = `
    <div>
      <h2 class="section-title">${escapeHtml(s.aboutTitle)}</h2>
    </div>
    <div class="card about-box">${escapeHtml(s.aboutMessage)}</div>
  `;
}

// ---------------- SHELL & LIFECYCLE ----------------

function renderMain() {
  const main = document.getElementById("main-content");
  if (state.activeTab === "statement") {
    renderStatementTab(main);
  } else if (state.activeTab === "calculator") {
    renderCalculatorTab(main);
  } else if (state.activeTab === "generator") {
    renderGeneratorTab(main);
  } else {
    renderAboutTab(main);
  }
}

function renderAll() {
  renderTopBar();
  renderNav();
  renderMain();
  renderSettingsDrawer();
  renderHelpModal();
}

function openSettingsAndFocusKey() {
  state.settingsOpen = true;
  renderSettingsDrawer();
  requestAnimationFrame(() => {
    const keyInput = document.getElementById("settings-api-key-input");
    if (keyInput) {
      keyInput.focus();
      keyInput.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  });
}

function bindGlobalModals() {
  document.getElementById("btn-open-settings").addEventListener("click", () => {
    state.settingsOpen = true;
    renderSettingsDrawer();
  });

  document.getElementById("btn-close-settings").addEventListener("click", () => {
    state.settingsOpen = false;
    renderSettingsDrawer();
  });

  document.getElementById("settings-overlay").addEventListener("click", (e) => {
    if (e.target.id === "settings-overlay") {
      state.settingsOpen = false;
      renderSettingsDrawer();
    }
  });

  document.getElementById("btn-open-help").addEventListener("click", () => {
    state.helpOpen = true;
    renderHelpModal();
  });

  document.getElementById("btn-close-help").addEventListener("click", () => {
    state.helpOpen = false;
    renderHelpModal();
  });

  document.getElementById("btn-close-help-x").addEventListener("click", () => {
    state.helpOpen = false;
    renderHelpModal();
  });

  document.getElementById("help-overlay").addEventListener("click", (e) => {
    if (e.target.id === "help-overlay") {
      state.helpOpen = false;
      renderHelpModal();
    }
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (state.settingsOpen) {
        state.settingsOpen = false;
        renderSettingsDrawer();
      }
      if (state.helpOpen) {
        state.helpOpen = false;
        renderHelpModal();
      }
    }
  });

  const mediaDark = window.matchMedia?.("(prefers-color-scheme: dark)");
  if (mediaDark?.addEventListener) {
    mediaDark.addEventListener("change", () => {
      if (state.settings.theme === "auto") {
        applyTheme("auto");
      }
    });
  }
}

applyTheme(state.settings.theme);
document.documentElement.lang =
  state.settings.language === "en" ? "en" : state.settings.language === "es" ? "es" : "pt-BR";
bindGlobalModals();
renderAll();
