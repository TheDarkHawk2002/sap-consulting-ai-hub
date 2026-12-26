const cds = require("@sap/cds");
const express = require("express");
const path = require("path");

cds.on("bootstrap", (app) => {
  // Security headers (Clean-Core BTP best practice)
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
  });

  // Healthcheck endpoint for Docker / Kubernetes / SAP BTP Cloud Foundry
  app.get("/health", (_req, res) => {
    res.json({ status: "ok", service: "sap-consulting-ai-hub", runtime: "SAP CAP Node.js" });
  });

  // Serve SAP Fiori Horizon UI & verified architecture/process diagrams
  const uiDir = path.join(__dirname, "..", "app", "fiori-copilot");
  const diagramsDir = path.join(__dirname, "..", "docs", "diagrams");
  app.use("/fiori-copilot", express.static(uiDir));
  app.use("/docs/diagrams", express.static(diagramsDir));
  app.get("/", (_req, res) => res.redirect("/fiori-copilot/"));
});

module.exports = cds.server;
