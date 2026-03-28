# 📅 Workly: Backend / Frontend Integration Guide

## 🏢 1. Connecting Workly to Agently (Backend)
Workly now has an "Omni-Brain" available for it. Agently will push data into Workly whenever it books a customer via WhatsApp or Instagram.

### **New Endpoint: `POST /api/v1/integrations/agently`**
- **Endpoint Action**: Receive the data and create an appointment or service booking.
- **Request Metadata**:
```json
{
  \"intent\": \"CREATE_APPOINTMENT\",
  \"contactId\": \"...\",
  \"date\": \"YYYY-MM-DD\",
  \"time\": \"HH:mm\",
  \"interest\": \"...\"
}
```

---

## 🛠️ 2. Webhook Listener Requirements
Workly should notify Agently's **Universal Webhook** (`POST /api/v1/webhooks/omni`) when:
1. **📅 Appointment Booked**: (So Agently can send a confirmation on WhatsApp).
2. **🎁 Package Sold / Combo package sale**: (So Agently can track total value of the lead).
3. **🎟️ Voucher Sold**: (So Agently can help the customer use it later).

---

## 🎨 3. Workly Frontend UI Requirements
- **Status 1**: "📅 Connected to Agently Brain"
- **Status 2**: "🤖 AI Booking Source" (Add an icon/tag to any appointment that was booked via Agently).
- **Status 3**: "⚡ Real-Time Presence" (Indicator that the AI is active for this tenant).

---

## 🔑 4. Security
- **API Key**: Generate a 64-character token in Workly and add it to **Agently Tenant Settings**.
- **Auth**: Always include the `X-API-KEY` header in requests between the two platforms.

---

**Mission**: Workly is now a "Smart Service Machine" driven by the Agently Brain.
