const API = "/odata/v4/consulting";

let currentClient = "ALL";
let currentTab = "cockpit";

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
  const s = String(val || "");
  if (["CRITICAL", "BLOCKED", "P1", "REJECTED"].includes(s)) return `<span class="badge b-crit">${s}</span>`;
  if (["PENDING", "PENDING_APPROVAL", "LOW", "OPEN", "ESCALATED", "P2"].includes(s)) return `<span class="badge b-warn">${s}</span>`;
  if (["APPROVED", "OK", "REORDERED", "RELEASED", "RESOLVED"].includes(s)) return `<span class="badge b-ok">${s}</span>`;
  return `<span class="badge b-info">${s}</span>`;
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

async function loadAll() {
  const filterQ = currentClient !== "ALL" ? `&$filter=client_code eq '${currentClient}'` : "";
  const [kpis, clients, orders, stocks, isu, tickets, proposals, audits] = await Promise.all([
    odataGet(`/getDashboardKpis(clientCode='${currentClient}')`),
    odataGet(`/Clients?$orderby=code asc`),
    odataGet(`/PurchaseOrders?$orderby=delayDays desc${filterQ}`),
    odataGet(`/WarehouseStocks?$orderby=criticality asc,availableQty asc${filterQ}`),
    odataGet(`/MeterToCashCases?$orderby=daysBlocked desc${filterQ}`),
    odataGet(`/ConsultingTickets?$orderby=priority asc,ageHours desc${filterQ}`),
    odataGet(`/AIProposals?$orderby=createdAt desc`),
    odataGet(`/AgentAuditLogs?$orderby=createdAt desc&$top=15`),
  ]);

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
  document.getElementById("kpiOrdersSub").textContent = `${eur(kpis.delayedOrdersValueEur)} im Verzug`;
  document.getElementById("kpiStocks").textContent = `${kpis.criticalStocksCount} eng`;
  document.getElementById("kpiIsu").textContent = `${kpis.blockedIsuCount} gesperrt`;
  document.getElementById("kpiIsuSub").textContent = `${eur(kpis.blockedIsuValueEur)} blockiert`;
  document.getElementById("kpiProposals").textContent = `${kpis.pendingProposalsCount} offen`;
  document.getElementById("kpiAuditsSub").textContent = `${kpis.totalAgentRuns} KI-Läufe protokolliert`;

  // Cockpit Tables
  document.getElementById("clientsTableWrap").innerHTML = `
    <table>
      <thead><tr><th>Mandant</th><th>Branche</th><th>SAP-System</th><th>Region</th><th>SLA</th></tr></thead>
      <tbody>
        ${clients.value
          .map(
            (c) => `<tr>
              <td><strong>${c.name}</strong> <span class="mono muted">(${c.code})</span></td>
              <td>${c.industry}</td>
              <td class="mono">${c.sapSystem}</td>
              <td>${c.region}</td>
              <td class="mono">${c.slaHours}h</td>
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
              <td class="mono">${t.ticketId}</td>
              <td><span class="tag">${t.sapModule}</span></td>
              <td>${statusBadge(t.priority)}</td>
              <td>${t.title}</td>
              <td>${statusBadge(t.status)}</td>
            </tr>`
          )
          .join("")}
      </tbody>
    </table>`;

  // S/4HANA Process Tables
  document.getElementById("mmTableWrap").innerHTML = `
    <table>
      <thead><tr><th>Bestellnr.</th><th>Kunde</th><th>Lieferant</th><th>Werk</th><th>Materialgruppe</th><th>Nettowert</th><th>Verzug</th><th>Status</th></tr></thead>
      <tbody>
        ${orders.value
          .map(
            (o) => `<tr>
              <td class="mono"><strong>${o.poNumber}</strong></td>
              <td class="mono">${o.client_code}</td>
              <td>${o.vendorName}</td>
              <td class="mono">${o.plant}</td>
              <td>${o.materialGroup}</td>
              <td class="mono">${eur(o.netValueEur)}</td>
              <td class="mono">${o.delayDays > 0 ? `${o.delayDays} T` : "0 T"}</td>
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
              <td><strong>${s.materialId}</strong><br/><span class="muted">${s.materialName}</span></td>
              <td class="mono">${s.plant}/${s.storageLocation}</td>
              <td class="mono">${s.availableQty} / ${s.safetyStock} ${s.unit}</td>
              <td>${statusBadge(s.stockStatus)}</td>
            </tr>`
          )
          .join("")}
      </tbody>
    </table>`;

  document.getElementById("isuTableWrap").innerHTML = `
    <table>
      <thead><tr><th>Fall-ID</th><th>Segment</th><th>Problem</th><th>Blockiert</th><th>Status</th></tr></thead>
      <tbody>
        ${isu.value
          .map(
            (m) => `<tr>
              <td class="mono"><strong>${m.caseId}</strong></td>
              <td>${m.customerSegment}</td>
              <td>${m.issueType}</td>
              <td class="mono">${eur(m.blockedAmount)} (${m.daysBlocked}T)</td>
              <td>${statusBadge(m.status)}</td>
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
          <thead><tr><th>Modus</th><th>Mandant</th><th>Tools</th><th>Vorschläge</th><th>Latenz</th><th>Frage</th></tr></thead>
          <tbody>
            ${audits.value
              .map(
                (a) => `<tr>
                  <td class="mono"><span class="badge b-info">${a.mode}</span></td>
                  <td class="mono">${a.clientScope}</td>
                  <td class="mono">${a.toolsExecuted}</td>
                  <td class="mono">${a.proposalsCount}</td>
                  <td class="mono">${a.latencyMs} ms</td>
                  <td>${a.question}</td>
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
          <div class="proposal-title">${p.title}</div>
          ${statusBadge(p.status)}
        </div>
        <div class="proposal-meta">
          ${p.rationale} · <strong>Effekt:</strong> ${p.estimatedImpact || "–"}
        </div>
        <div class="proposal-actions">
          ${
            p.status === "PENDING_APPROVAL"
              ? `<button class="btn-approve" data-approve="${p.ID}">Freigeben &amp; in SAP buchen</button>
                 <button class="btn-reject" data-reject="${p.ID}">Ablehnen</button>`
              : `<span class="muted">Geprüft von ${p.reviewedBy || "Berater"}: ${p.reviewNote || p.status}</span>`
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
    document.getElementById("copilotLatency").textContent = `${res.latencyMs} ms`;
    document.getElementById("copilotSummary").textContent = res.summary;
    document.getElementById("copilotSummary").classList.remove("muted");
    document.getElementById("copilotFindings").innerHTML = (res.findings || [])
      .map((f) => `<li>${f}</li>`)
      .join("");
    document.getElementById("toolTraceList").innerHTML = (res.toolTrace || [])
      .map(
        (t) => `
        <div class="trace-item">
          <div class="trace-head">
            <span>#${t.step} ${t.toolName}()</span>
            <span>${t.recordsFound} Zeilen · ${t.durationMs} ms</span>
          </div>
          <div class="trace-preview">Entity: ${t.odataEntity} | ${t.preview}</div>
        </div>`
      )
      .join("");
    await loadAll();
  } catch (e) {
    showToast(`Copilot-Fehler: ${e.message}`, true);
  } finally {
    btn.disabled = false;
    btn.textContent = "Copilot ausführen";
  }
}

// Event Wiring
document.querySelectorAll(".tab-btn").forEach((b) => {
  b.addEventListener("click", () => switchTab(b.dataset.tab));
});
document.querySelectorAll(".kpi-card[data-jump]").forEach((c) => {
  c.addEventListener("click", () => switchTab(c.dataset.jump));
});
document.getElementById("clientFilter").addEventListener("change", (e) => {
  currentClient = e.target.value;
  void loadAll();
});
document.getElementById("btnQuickCopilot").addEventListener("click", () => {
  switchTab("copilot");
  void runCopilot();
});
document.getElementById("btnRunCopilot").addEventListener("click", () => void runCopilot());
document.querySelectorAll(".preset-chip").forEach((chip) => {
  chip.addEventListener("click", () => void runCopilot(chip.dataset.q));
});
document.getElementById("btnReset").addEventListener("click", async () => {
  const res = await odataPost("/resetDemoData");
  showToast(res.message);
  await loadAll();
});

void loadAll();
