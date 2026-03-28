# 🛒 Orderly: Backend / Frontend Integration Guide

## 📦 1. Orderly Management vs. AI Brain (Backend)
Agently will act as the "Front-End Sales Agent" for Orderly. When a customer says "I want to buy shoes" on WhatsApp, Agently pushes the order to Orderly.

### **New Endpoint: `POST /api/v1/integrations/agently`**
- **Endpoint Action**: Receive Order intent and create a "DRAFT" order in Orderly.
- **Request Metadata**:
```json
{
  \"intent\": \"CREATE_ORDER\",
  \"contactId\": \"...\",
  \"product\": \"Sneakers\",
  \"qty\": \"2\",
  \"price\": \"99.99\"
}
```

---

## 🛠️ 2. Webhook Listener Requirements
Orderly should notify Agently's **Universal Webhook** (`POST /api/v1/webhooks/omni`) when:
1. **📦 Order Completed**: (So Agently can send a "Your order is ready" message to the customer on WhatsApp).
2. **📉 Low Stock Alert**: (So Agently can avoid suggesting out-of-stock items in chat).
3. **🚚 Order Shipped**: (So Agently can provide a tracking link on WhatsApp).

---

## 🎨 3. Orderly Frontend UI Requirements
- **Status 1**: "🛒 Connected to Agently Brain"
- **Status 2**: "🤖 AI Channel Source" (Add an "AI Order" tag to any order that came from the Voice/Text Brain).
- **Status 3**: "⚡ Omni-Channel Presence" (Indicator that the AI is active for this tenant).

---

## 🔑 4. Security
- **API Key**: Generate a 32-character token in Orderly and add it to **Agently Tenant Settings**.
- **Auth**: Always include the `X-API-KEY` header in requests between the two platforms.

---

**Mission**: Orderly is now a "Smart Retail Engine" powered by the Agently Brain.
