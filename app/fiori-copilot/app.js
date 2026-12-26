const API = "/odata/v4/consulting";

let currentClient = "ALL";
let currentTab = "cockpit";
let lastIsuCases = [];
let lastConsultantDraft = "";

/** Escape all dynamic strings before interpolating into innerHTML (prevents stored/reflected DOM XSS). */
function escapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function showToast(msg, isError = false) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.className = `toast ${isError ? "error" : ""}`;
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => el.classList.add("hidden"), 4500);
}

async function odataGet(path) {
  const res = await fetch(`${API}${path}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function odataPost(path, body = {}) {
  const res = await fetch(`${API}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function eur(v) {
  return `${Number(v || 0).toLocaleString("de-DE", { maximumFractionDigits: 0 })} €`;
}

function statusBadge(val) {
  const raw = String(val || "");
  const safe = escapeHtml(raw);
  if (["CRITICAL", "BLOCKED", "P1", "REJECTED"].includes(raw)) return `<span class="badge b-crit">${safe}</span>`;
  if (["PENDING", "PENDING_APPROVAL", "LOW", "OPEN", "ESCALATED", "P2", "CHECK_READING"].includes(raw))
    return `<span class="badge b-warn">${safe}</span>`;
  if (["APPROVED", "OK", "REORDERED", "RELEASED", "RESOLVED"].includes(raw)) return `<span class="badge b-ok">${safe}</span>`;
  return `<span class="badge b-info">${safe}</span>`;
}

function actionLabel(actionType) {
  const map = {
    REQUEST_CHECK_READING: "EL28 Kontrollablesung",
    OPEN_MAKO_CLARIFICATION: "EMMA MaKo <24h",
    VERIFY_METER_SWAP: "EG31 Gerätewechsel",
    RELEASE_ISU_BLOCK: "ERCH Freigabe",
    APPROVE_PO: "MM Freigabe",
    REPLENISH_STOCK: "EWM Nachbestellung",
    ESCALATE_TICKET: "P1 Eskalation",
  };
  return map[actionType] || actionType || "Aktion";
}
function switchTab(tabId) {
  currentTab = tabId;
  document.querySelectorAll(".tab-btn").forEach((b) => {
    const on = b.dataset.tab === tabId;
    b.classList.toggle("active", on);
    b.setAttribute("aria-selected", String(on));
  });
  document.querySelectorAll(".tab-panel").forEach((p) => {
    p.classList.toggle("active", p.id === `tab-${tabId}`);
  });
}

function renderM2cChain(isuList) {
  const stages = [
    { key: "PLAUSIBILITY", code: "01 · EL28", name: "Plausibilität", filter: (c) => c.processStep === "PLAUSIBILITY" },
    { key: "MAKO_CLARIFICATION", code: "02 · EMMA", name: "MaKo / BPEM", filter: (c) => c.processStep === "MAKO_CLARIFICATION" },
    { key: "METER_SWAP", code: "03 · EG31", name: "Gerätewechsel", filter: (c) => c.processStep === "METER_SWAP" },
    {
      key: "BILLING",
      code: "04 · ERCH",
      name: "Abrechnung",
      filter: (c) => ["BILLING_READY", "INVOICED"].includes(c.processStep) || c.status === "RELEASED",
    },
  ];

  const wrap = document.getElementById("m2cChainWrap");
  wrap.innerHTML = stages
    .map((st, idx) => {
      const items = (isuList || []).filter(st.filter);
      const sum = items.reduce((acc, x) => acc + Number(x.blockedAmount || 0), 0);
      const hasBlocked = items.some((x) => x.status === "BLOCKED");
      const hasCritical = hasBlocked && items.some((x) => Number(x.makoDeadlineHours) <= 24 || Number(x.deviationPct) > 35);
      const cls = st.key === "BILLING" ? "stage-ok" : hasCritical ? "stage-crit" : hasBlocked ? "stage-warn" : "stage-ok";
      const pill =
        st.key === "BILLING"
          ? `<span class="m2c-status-pill st-ok">Bereit</span>`
          : hasCritical
            ? `<span class="m2c-status-pill st-crit">${st.key === "MAKO_CLARIFICATION" ? "Frist <24h" : "Stopp >35%"}</span>`
            : hasBlocked
              ? `<span class="m2c-status-pill st-warn">Prüfen</span>`
              : `<span class="m2c-status-pill st-ok">OK</span>`;
      const chevron = idx < stages.length - 1 ? `<div class="m2c-arrow" aria-hidden="true">›</div>` : "";
      return `
        <div class="m2c-stage ${cls}" data-jump="processes" title="Zur BPEM-Liste wechseln">
          <div class="m2c-step-code">${st.code}</div>
          <div class="m2c-step-name">${st.name}</div>
          <div class="m2c-step-count">${items.length} ${items.length === 1 ? "Fall" : "Fälle"}</div>
          <div class="m2c-step-eur">${eur(sum)}</div>
          ${pill}
        </div>${chevron}`;
    })
    .join("");

  wrap.querySelectorAll("[data-jump]").forEach((el) => {
    el.addEventListener("click", () => switchTab(el.dataset.jump));
  });
}

function renderRiskChart(kpis) {
  const mmVal = Number(kpis.delayedOrdersValueEur || 0);
  const isuVal = Number(kpis.blockedIsuValueEur || 0);
  const maxEur = Math.max(mmVal, isuVal, 1);
  const rows = [
    {
      label: `SAP MM · Lieferverzug (${Number(kpis.delayedOrdersCount || 0)} Bestellungen)`,
      valueText: eur(mmVal),
      pct: Math.max(8, Math.round((mmVal / maxEur) * 100)),
      cls: "bar-crit",
    },
    {
      label: `SAP IS-U · Blockierter Cashflow (${Number(kpis.blockedIsuCount || 0)} BPEM-Fälle)`,
      valueText: eur(isuVal),
      pct: Math.max(8, Math.round((isuVal / maxEur) * 100)),
      cls: "bar-blue",
    },
    {
      label: `SAP EWM · Kritische Lagerbestände`,
      valueText: `${Number(kpis.criticalStocksCount || 0)} Materialien`,
      pct: Math.min(100, Math.max(10, Number(kpis.criticalStocksCount || 0) * 22)),
      cls: "bar-warn",
    },
    {
      label: `Consulting Delivery · SLA-kritische Tickets`,
      valueText: `${Number(kpis.slaRiskTicketsCount || 0)} P1-Risiken`,
      pct: Math.min(100, Math.max(10, Number(kpis.slaRiskTicketsCount || 0) * 35)),
      cls: "bar-slate",
    },
  ];

  document.getElementById("riskChartWrap").innerHTML = rows
    .map(
      (r) => `
      <div class="bar-row">
        <div class="bar-meta">
          <span>${escapeHtml(r.label)}</span>
          <span class="mono">${escapeHtml(r.valueText)}</span>
        </div>
        <div class="bar-track"><div class="bar-fill ${r.cls}" style="width:${r.pct}%"></div></div>
      </div>`
    )
    .join("");
}

function exportBpemCsv() {
  if (!lastIsuCases || lastIsuCases.length === 0) {
    showToast("Keine IS-U BPEM-Fälle zum Exportieren vorhanden.", true);
    return;
  }
  const headers = [
    "Fall-ID",
    "Mandant",
    "MaLo",
    "Segment",
    "Prozessschritt",
    "BPEM-Kategorie",
    "Vorjahr_kWh",
    "Aktuell_kWh",
    "Abweichung_Pct",
    "MaKo_Frist_h",
    "Blockiert_EUR",
    "Status",
    "Empfehlung",
  ];
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [
    headers.join(";"),
    ...lastIsuCases.map((c) =>
      [
        c.caseId,
        c.client_code,
        c.meteringPoint,
        c.customerSegment,
        c.processStep,
        c.bpemCategory,
        c.prevYearKwh,
        c.currentReadingKwh,
        c.deviationPct,
        c.makoDeadlineHours,
        c.blockedAmount,
        c.status,
        c.recommendedAction,
      ]
        .map(esc)
        .join(";")
    ),
  ];
  const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const stamp = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `sap_isu_bpem_export_${stamp}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showToast(`BPEM-Liste (${lastIsuCases.length} Fälle) als Excel-CSV exportiert.`);
}

async function copyConsultantDraft() {
  if (!lastConsultantDraft) return;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(lastConsultantDraft);
    } else {
      const ta = document.createElement("textarea");
      ta.value = lastConsultantDraft;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    showToast("Berater-Entwurf in die Zwischenablage kopiert.");
  } catch (e) {
    showToast(`Kopieren fehlgeschlagen: ${e.message}`, true);
  }
}

async function loadAll() {
  const safeClient = encodeURIComponent(currentClient);
  const filterQ = currentClient !== "ALL" ? `&$filter=client_code eq '${safeClient}'` : "";
  const proposalFilterQ = currentClient !== "ALL" ? `&$filter=clientCode eq '${safeClient}'` : "";
  const [kpis, clients, orders, stocks, isu, tickets, proposals, audits] = await Promise.all([
    odataGet(`/getDashboardKpis(clientCode='${safeClient}')`),
    odataGet(`/Clients?$orderby=code asc`),
    odataGet(`/PurchaseOrders?$orderby=delayDays desc${filterQ}`),
    odataGet(`/WarehouseStocks?$orderby=criticality asc,availableQty asc${filterQ}`),
    odataGet(`/MeterToCashCases?$orderby=makoDeadlineHours asc,blockedAmount desc${filterQ}`),
    odataGet(`/ConsultingTickets?$orderby=priority asc,ageHours desc${filterQ}`),
    odataGet(`/AIProposals?$orderby=createdAt desc${proposalFilterQ}`),
    odataGet(`/AgentAuditLogs?$orderby=createdAt desc&$top=15`),
  ]);

  lastIsuCases = isu.value || [];

  // Populate client dropdown once
  const sel = document.getElementById("clientFilter");
  if (sel.options.length <= 1 && clients.value) {
    for (const c of clients.value) {
      const opt = document.createElement("option");
      opt.value = c.code;
      opt.textContent = `${c.name} (${c.code})`;
      sel.appendChild(opt);
    }
  }

  // KPIs
  document.getElementById("kpiOrders").textContent = `${kpis.delayedOrdersCount} offen`;
  document.getElementById("kpiOrdersSub").textContent = `${eur(kpis.delayedOrdersValueEur)} Verzug`;
  document.getElementById("kpiStocks").textContent = `${kpis.criticalStocksCount} eng`;
  document.getElementById("kpiIsu").textContent = `${kpis.blockedIsuCount} gesperrt`;
  document.getElementById("kpiIsuSub").textContent = `${eur(kpis.blockedIsuValueEur)} blockiert`;
  document.getElementById("kpiProposals").textContent = `${kpis.pendingProposalsCount} offen`;
  document.getElementById("kpiAuditsSub").textContent = `${kpis.totalAgentRuns} KI-Läufe`;

  // Live Cockpit Charts
  renderM2cChain(lastIsuCases);
  renderRiskChart(kpis);

  // Cockpit Tables
  document.getElementById("clientsTableWrap").innerHTML = `
    <table>
      <thead><tr><th>Mandant</th><th>Branche</th><th>SAP-System</th><th>Region</th><th>SLA</th></tr></thead>
      <tbody>
        ${clients.value
          .map(
            (c) => `<tr>
              <td><strong>${escapeHtml(c.name)}</strong> <span class="mono muted">(${escapeHtml(c.code)})</span></td>
              <td>${escapeHtml(c.industry)}</td>
              <td class="mono">${escapeHtml(c.sapSystem)}</td>
              <td>${escapeHtml(c.region)}</td>
              <td class="mono">${Number(c.slaHours || 0)}h</td>
            </tr>`
          )
          .join("")}
      </tbody>
    </table>`;

  document.getElementById("cockpitTicketsWrap").innerHTML = `
    <table>
      <thead><tr><th>Ticket</th><th>Modul</th><th>Prio</th><th>Thema</th><th>Status</th></tr></thead>
      <tbody>
        ${tickets.value
          .map(
            (t) => `<tr>
              <td class="mono">${escapeHtml(t.ticketId)}</td>
              <td><span class="tag">${escapeHtml(t.sapModule)}</span></td>
              <td>${statusBadge(t.priority)}</td>
              <td>${escapeHtml(t.title)}</td>
              <td>${statusBadge(t.status)}</td>
            </tr>`
          )
          .join("")}
      </tbody>
    </table>`;

  // SAP IS-U Meter-to-Cash BPEM Table
  document.getElementById("isuTableWrap").innerHTML = `
    <table>
      <thead>
        <tr>
          <th>Fall-ID</th>
          <th>MaLo</th>
          <th>BPEM-Typ</th>
          <th>Abw. Vorjahr</th>
          <th>MaKo-Frist</th>
          <th>Blockiert</th>
          <th>Status</th>
          <th>Nächster Schritt</th>
        </tr>
      </thead>
      <tbody>
        ${lastIsuCases
          .map((m) => {
            const dev = Number(m.deviationPct || 0);
            const devFmt = dev.toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
            const devBadge =
              dev > 35
                ? `<span class="badge b-crit">+${devFmt} %</span>`
                : `<span class="mono">+${devFmt} %</span>`;
            const deadline = Number(m.makoDeadlineHours || 0);
            const makoCell =
              m.status === "BLOCKED" && deadline > 0 && deadline <= 24
                ? `<span class="badge b-crit">${deadline}h !</span>`
                : deadline > 0
                  ? `<span class="mono">${deadline}h</span>`
                  : `<span class="muted">keine</span>`;
            return `<tr>
              <td class="mono"><strong>${escapeHtml(m.caseId)}</strong></td>
              <td class="mono">${escapeHtml(m.meteringPoint)}</td>
              <td><span class="tag">${escapeHtml(m.bpemCategory)}</span></td>
              <td>${devBadge}</td>
              <td>${makoCell}</td>
              <td class="mono">${eur(m.blockedAmount)}</td>
              <td>${statusBadge(m.status)}</td>
              <td>${escapeHtml(m.recommendedAction)}</td>
            </tr>`;
          })
          .join("")}
      </tbody>
    </table>`;

  // SAP MM & EWM Tables
  document.getElementById("mmTableWrap").innerHTML = `
    <table>
      <thead><tr><th>Bestellnr.</th><th>Lieferant</th><th>Werk</th><th>Wert</th><th>Verzug</th><th>Status</th></tr></thead>
      <tbody>
        ${orders.value
          .map(
            (o) => `<tr>
              <td class="mono"><strong>${escapeHtml(o.poNumber)}</strong></td>
              <td>${escapeHtml(o.vendorName)}</td>
              <td class="mono">${escapeHtml(o.plant)}</td>
              <td class="mono">${eur(o.netValueEur)}</td>
              <td class="mono">${Number(o.delayDays || 0) > 0 ? `${Number(o.delayDays)} T` : "0 T"}</td>
              <td>${statusBadge(o.approvalStatus)}</td>
            </tr>`
          )
          .join("")}
      </tbody>
    </table>`;

  document.getElementById("ewmTableWrap").innerHTML = `
    <table>
      <thead><tr><th>Material</th><th>Lager</th><th>Bestand / Min</th><th>Status</th></tr></thead>
      <tbody>
        ${stocks.value
          .map(
            (s) => `<tr>
              <td><strong>${escapeHtml(s.materialId)}</strong><br/><span class="muted">${escapeHtml(s.materialName)}</span></td>
              <td class="mono">${escapeHtml(s.plant)}/${escapeHtml(s.storageLocation)}</td>
              <td class="mono">${Number(s.availableQty || 0)} / ${Number(s.safetyStock || 0)} ${escapeHtml(s.unit)}</td>
              <td>${statusBadge(s.stockStatus)}</td>
            </tr>`
          )
          .join("")}
      </tbody>
    </table>`;

  // Human-in-the-Loop Proposals
  renderProposals(proposals.value);

  // Audit Log
  document.getElementById("auditTableWrap").innerHTML =
    audits.value.length === 0
      ? `<p class="muted">Noch keine KI-Copilot-Läufe aufgezeichnet. Starte eine Analyse im Tab „KI-Copilot“.</p>`
      : `<table>
          <thead><tr><th>Modus</th><th>Mandant / Intent</th><th>Tools</th><th>Vorschläge</th><th>Latenz</th><th>Frage</th></tr></thead>
          <tbody>
            ${audits.value
              .map(
                (a) => `<tr>
                  <td class="mono"><span class="badge b-info">${escapeHtml(a.mode)}</span></td>
                  <td class="mono">${escapeHtml(a.clientScope)}</td>
                  <td class="mono">${Number(a.toolsExecuted || 0)}</td>
                  <td class="mono">${Number(a.proposalsCount || 0)}</td>
                  <td class="mono">${Number(a.latencyMs || 0)} ms</td>
                  <td>${escapeHtml(a.question)}</td>
                </tr>`
              )
              .join("")}
          </tbody>
        </table>`;
}

function renderProposals(list) {
  const wrap = document.getElementById("proposalsList");
  if (!list || list.length === 0) {
    wrap.innerHTML = `<p class="muted">Keine Handlungsvorschläge vorhanden. Starte den KI-Copilot, um Vorschläge aus den Live-Daten zu erzeugen.</p>`;
    return;
  }
  wrap.innerHTML = list
    .map(
      (p) => `
      <div class="proposal-item">
        <div class="proposal-top">
          <div class="proposal-title">${escapeHtml(p.title)}</div>
          <div class="proposal-badges">
            <span class="tag">${escapeHtml(actionLabel(p.actionType))}</span>
            ${statusBadge(p.status)}
          </div>
        </div>
        <div class="proposal-meta">${escapeHtml(p.rationale)}</div>
        <div class="proposal-actions">
          ${
            p.status === "PENDING_APPROVAL"
              ? `<button class="btn-approve" data-approve="${escapeHtml(p.ID)}">Freigeben</button>
                 <button class="btn-reject" data-reject="${escapeHtml(p.ID)}">Ablehnen</button>
                 <span class="impact-chip">${escapeHtml(p.estimatedImpact || "Geprüft")}</span>`
              : `<span class="muted">Geprüft: ${escapeHtml(p.reviewedBy || "Berater")} · ${escapeHtml(p.reviewNote || p.status)}</span>`
          }
        </div>
      </div>`
    )
    .join("");

  wrap.querySelectorAll("[data-approve]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      try {
        const res = await odataPost("/approveProposal", {
          proposalID: btn.dataset.approve,
          reviewer: "Okan Yakin (SAP Consultant)",
        });
        showToast(res.message);
        await loadAll();
      } catch (e) {
        showToast(`Fehler bei Freigabe: ${e.message}`, true);
      }
    });
  });

  wrap.querySelectorAll("[data-reject]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      try {
        const res = await odataPost("/rejectProposal", {
          proposalID: btn.dataset.reject,
          reviewer: "Okan Yakin (SAP Consultant)",
          reason: "Manuelle Prüfung vor Buchung erforderlich",
        });
        showToast(res.message);
        await loadAll();
      } catch (e) {
        showToast(`Fehler bei Ablehnung: ${e.message}`, true);
      }
    });
  });
}

async function runCopilot(customQuestion) {
  const input = document.getElementById("copilotInput");
  if (customQuestion) input.value = customQuestion;
  const btn = document.getElementById("btnRunCopilot");
  btn.disabled = true;
  btn.textContent = "Analysiert SAP-Daten…";
  try {
    const res = await odataPost("/askCopilot", {
      question: input.value,
      clientCode: currentClient,
    });
    document.getElementById("copilotModeBadge").textContent = res.mode;
    const intentBadge = document.getElementById("copilotIntentBadge");
    if (res.detectedIntent) {
      intentBadge.textContent = `Intent: ${res.detectedIntent}`;
      intentBadge.classList.remove("hidden");
    }
    document.getElementById("copilotLatency").textContent = `${res.latencyMs} ms`;
    document.getElementById("copilotSummary").textContent = res.summary;
    document.getElementById("copilotSummary").classList.remove("muted");
    document.getElementById("copilotFindings").innerHTML = (res.findings || [])
      .map((f) => `<li>${escapeHtml(f)}</li>`)
      .join("");

    if (res.consultantDraft) {
      lastConsultantDraft = res.consultantDraft;
      document.getElementById("copilotDraftPreview").textContent = res.consultantDraft;
      document.getElementById("draftWrap").classList.remove("hidden");
    }

    document.getElementById("toolTraceList").innerHTML = (res.toolTrace || [])
      .map(
        (t) => `
        <div class="trace-item">
          <div class="trace-head">
            <span>#${Number(t.step)} ${escapeHtml(t.toolName)}()</span>
            <span>${Number(t.recordsFound)} Zeilen · ${Number(t.durationMs)} ms</span>
          </div>
          <div class="trace-preview">Entity: ${escapeHtml(t.odataEntity)} | ${escapeHtml(t.preview)}</div>
        </div>`
      )
      .join("");
    await loadAll();
  } catch (e) {
    showToast(`Copilot-Fehler: ${e.message}`, true);
  } finally {
    btn.disabled = false;
    btn.textContent = "Prüfen";
  }
}

// Event Wiring
document.querySelectorAll(".tab-btn").forEach((b) => {
  b.addEventListener("click", () => switchTab(b.dataset.tab));
});
document.querySelectorAll(".kpi-card[data-jump]").forEach((c) => {
  c.addEventListener("click", () => switchTab(c.dataset.jump));
});
document.querySelectorAll(".mini-tab").forEach((b) => {
  b.addEventListener("click", () => {
    document.querySelectorAll(".mini-tab").forEach((x) => x.classList.remove("active"));
    b.classList.add("active");
    const isIsu = b.dataset.abap === "isu";
    document.getElementById("abapCodeIsu").classList.toggle("hidden", !isIsu);
    document.getElementById("abapCodeMm").classList.toggle("hidden", isIsu);
  });
});
document.getElementById("clientFilter").addEventListener("change", (e) => {
  currentClient = e.target.value;
  void loadAll();
});
document.getElementById("btnQuickCopilot").addEventListener("click", () => {
  switchTab("copilot");
  void runCopilot("Welche IS-U Meter-to-Cash BPEM-Fälle und MaKo-Fristen blockieren Cashflow?");
});
document.getElementById("btnQuickDocCase").addEventListener("click", () => {
  if (currentClient !== "ALL" && currentClient !== "RHEINEN") {
    currentClient = "ALL";
    document.getElementById("clientFilter").value = "ALL";
  }
  switchTab("copilot");
  void runCopilot("Warum ist ISU-2026-901 gesperrt und was soll ich tun?");
});
document.getElementById("btnHeroCopilotIsu").addEventListener("click", () => {
  void runCopilot("Welche IS-U Meter-to-Cash BPEM-Fälle und MaKo-Fristen blockieren Cashflow?");
});
document.getElementById("btnHeroCopilotDoc").addEventListener("click", () => {
  if (currentClient !== "ALL" && currentClient !== "RHEINEN") {
    currentClient = "ALL";
    document.getElementById("clientFilter").value = "ALL";
  }
  void runCopilot("Warum ist ISU-2026-901 gesperrt und was soll ich tun?");
});
document.getElementById("btnHeroExportCsv").addEventListener("click", exportBpemCsv);
document.getElementById("btnHeroToCopilot").addEventListener("click", () => switchTab("copilot"));
document.getElementById("btnHeroGovRun").addEventListener("click", () => {
  switchTab("copilot");
  void runCopilot("Welche IS-U Meter-to-Cash BPEM-Fälle und MaKo-Fristen blockieren Cashflow?");
});
document.getElementById("btnToggleDraft").addEventListener("click", () => {
  const pre = document.getElementById("copilotDraftPreview");
  const isHidden = pre.classList.toggle("hidden");
  document.getElementById("btnToggleDraft").textContent = isHidden ? "Vorschau" : "Ausblenden";
});
document.getElementById("btnRunCopilot").addEventListener("click", () => void runCopilot());
document.querySelectorAll(".preset-chip").forEach((chip) => {
  chip.addEventListener("click", () => void runCopilot(chip.dataset.q));
});
document.getElementById("btnExportBpemCsv").addEventListener("click", exportBpemCsv);
document.getElementById("btnCopyDraft").addEventListener("click", () => void copyConsultantDraft());
document.getElementById("btnReset").addEventListener("click", async () => {
  const res = await odataPost("/resetDemoData");
  showToast(res.message);
  await loadAll();
});

void loadAll();
