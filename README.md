# SAP Consulting AI Hub

**Clean-Core SAP BTP CAP Prototyp (OData V4 + Fiori UI + Read-Only KI-Copilot) für SAP IS-U, MM und EWM.**

Das Tool spart SAP-Beratern und Sachbearbeitern die manuelle Vorprüfung von Abrechnungs- und Logistik-Sperren: Die KI priorisiert kritische Fälle (wie unplausible Zählerstandssprünge oder knappe MaKo-Fristen), bereitet Kunden-Notizen und CSV-Exporte vor und bucht erst nach menschlicher 4-Augen-Freigabe.

> **Fachkonzept & Testmatrix:** [`docs/Loesungskonzept_KI_Meter_to_Cash.md`](docs/Loesungskonzept_KI_Meter_to_Cash.md) (7 Abnahmetests `TC-01` bis `TC-07`).

---

## Architektur & SAP IS-U Logik

![SAP BTP Clean-Core Architektur](docs/diagrams/clean_core_btp_architecture.png)

Unplausible Zählerstandssprünge über 35 % (wie `ISU-2026-901` mit `+218,0 %`) werden **nie blind freigegeben**, sondern als Kontrollablesung (`EL28`) eingestuft. Knappe MaKo-Fristen unter 24h priorisiert der Agent als `UTILMD`-Klärfall (`EMMA`).

![SAP IS-U Meter-to-Cash BPEM Entscheidungsfluss](docs/diagrams/meter_to_cash_bpem_flow.png)

---

## Live-Oberfläche

### 1. Cockpit (Live-KPIs, Meter-to-Cash Status & Risiko)
![SAP Fiori Cockpit](docs/screenshots/01_sap_cockpit.png)

### 2. KI-Copilot (Beleg-Routing, Read-Only Tool-Trace, 1-Klick Mail & 4-Augen-Freigabe)
![SAP KI-Copilot](docs/screenshots/02_sap_ai_copilot_trace.png)

### 3. S/4HANA & IS-U Prozesse (`@readonly` OData V4 + Excel CSV-Export)
![S/4HANA Prozesse](docs/screenshots/03_s4hana_odata_processes.png)

### 4. Architektur & ABAP Cloud / RAP Referenz
Enthält [`ZI_ISU_MeterToCash_BPEM.ddls.asddls`](abap-reference/ZI_ISU_MeterToCash_BPEM.ddls.asddls) sowie [`ZI_PurchaseOrder_AI`](abap-reference/ZI_PurchaseOrder_AI.ddls.asddls) mit Unmanaged RAP [`BDEF`](abap-reference/ZI_PurchaseOrder_AI.bdef).

![Architektur und ABAP RAP](docs/screenshots/04_clean_core_abap_rap.png)

---

## Tech-Stack
- **SAP BTP:** SAP CAP (`@sap/cds`), OData V4 (`@readonly` geschützt), Fiori Annotations (`srv/annotations.cds`), `mta.yaml`
- **KI & Governance:** Read-Only Tool-Calling (`srv/agent/sapAgent.js`), 4-Augen-Freigabe (`AIProposals`), Audit-Log (`AgentAuditLogs`), optional `OPENAI_API_KEY`
- **Qualität:** 11 automatisierte CAP-, Mandanten- und Security-Tests, Non-Root `Dockerfile` (`node:22-slim`), GitHub Actions CI

## Schnellstart
```bash
npm install
npm test
npm start
# http://localhost:4004/fiori-copilot/
```
Oder per Docker: `docker compose up --build`

## Limitationen
Simuliertes S/4HANA- und IS-U-Datenmodell auf lokalem SQLite/CAP (kein produktives ERP-System). Alle Kunden, MaLo-IDs und Belege sind fiktiv.
