# ⚙️ WhatsApp CRM - Backend

The core engine of the WhatsApp OS, handling logic, database persistence, and Meta API integrations.

## 🛠️ Tech Stack
- **Runtime**: [Node.js](https://nodejs.org/)
- **Framework**: [Express.js](https://expressjs.com/)
- **Language**: [TypeScript](https://www.typescriptlang.org/)
- **ORM**: [Prisma](https://www.prisma.io/)
- **Database**: PostgreSQL (or MySQL)
- **WhatsApp Integration**: Meta Cloud API

## ✨ Features

### 🏢 Multi-Tenant Architecture
- Isolated data for each tenant using `tenantId` across all models.
- `tenantResolver` middleware for context-aware request handling.

### 📩 Webhook System
- **Core Webhook**: Processes Meta notifications (sent, delivered, read, received).
- **Flow Webhook**: Specialized handler for WhatsApp Interactive Flows.
- **Universal Order Webhook**: Public endpoint for external store integrations (`/api/v1/webhooks/orders/:token`).

### 🔓 Public API Gateway
- Authenticated via secure API Keys (`wa_live_...`).
- Programmatic customer ingestion (`/ingest-customer`).
- Programmatic template sending (`/send-template`).

### 📂 Domain Logic (Services)
- **Campaign Service**: Orchestrates message broadcasts to tagged contacts.
- **Template Service**: Manages local CRUD and Meta approval workflows.
- **Contact Service**: Handles upserts, tagging logic, and CSV imports.

### 🛡️ Middleware
- `resolveTenant`: Identifies the store context from JWT or URL params.
- `apiKeyAuth`: Validates external requests for the Public API.
- `webhookTokenAuth`: High-performance token validation for incoming orders.

## 🏗️ Project Structure
- `src/controllers`: Request/Response handling layer.
- `src/services`: Core business logic and Meta integrations.
- `src/repositories`: Direct data access via Prisma.
- `src/routes`: API endpoint definitions.
- `src/webhooks`: Domain-specific webhook handlers.
- `src/middlewares`: Security and context resolvers.
- `prisma/`: Database schema and migration tracking.

---
© 2026 WhatsApp OS Gateway by Agently Enterprise.
