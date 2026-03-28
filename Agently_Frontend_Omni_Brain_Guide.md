# 🧠 Agently Frontend: Omni-Brain Integration Guide

## 🏢 1. New Tenant Settings Requirements
To support the **Omni-Brain** architecture, the Agently Dashboard UI must be updated to allow Tenants to connect their other business apps.

### **New Fields in settings/tenant/ai**
Add the following inputs to the "AI & Integrations" section:

1. **🔗 Workly URL**: (Text Input, e.g., `https://workly.yourdomain.com`)
2. **🔑 Workly API Key**: (Password/Hidden Input)
3. **🛒 Orderly URL**: (Text Input, e.g., `https://orderly.yourdomain.com`)
4. **🔑 Orderly API Key**: (Password/Hidden Input)

---

## 📅 2. Appointment Dashboard Updates
The `GET /api/v1/appointments` API now includes a **`campaign`** object.
- **Frontend Action**: Display the `campaign.name` (if present) in the Appointment table so staff know which ad or offer triggered the booking.
- **Data Shape**:
```json
{
  \"id\": \"...\",
  \"startTime\": \"...\",
  \"campaign\": { \"id\": \"...\", \"name\": \"New House Campaign\" }
}
```

---

## 💬 3. Omni-Brain Debug Logs
In the Chat/Conversation view, we should show "Brain Actions" in the sidebar or an activity log:
- **Status 1**: "🛒 Order Pushed to Orderly"
- **Status 2**: "📅 Booking Pushed to Workly"
- **Action**: Check for these "intents" in the message metadata.

---

## 🛠️ 4. Technical Endpoints for Frontend
1. **Update Settings**: `PATCH /api/v1/tenant/settings` (Include the 4 new workly/orderly fields).
2. **Fetch History**: `GET /api/v1/chat/:id/messages` (Now enriched with name-capture events).

---

**Mission**: Make the Agently UI the "Central Command" for all connected business apps.
