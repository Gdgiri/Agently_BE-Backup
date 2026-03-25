# 🎨 Frontend Expectations: Campaign Intelligence & Smart Booking

The backend and AI engine are now **100% optimized** for multi-vertical campaigns (Real Estate, Cars, etc.). To finalize the product, we expect the frontend team to implement the following UI elements to connect with these new data fields:

---

## 🚦 1. Campaign Creation View (Admin Dashboard)
We now support "Intent Pre-Setting" for every campaign.
- **NEW FIELD**: `Default Service Interest` (String).
- **EXPECTATION**: When an Admin creates a campaign (e.g., "New Plot Launch"), they should see a field to set a default "Interest."
- **EXAMPLE**: If they type *"Luxury Villa Tour"* in this field, the AI will automatically know to pitch "Luxury Villa Tours" to anyone who replies to that campaign.
- **BACKEND FIELD**: `Campaign.serviceInterest`

---

## 📈 2. Appointment List View (Tracking & Attribution)
We have added attribution so you can prove the VALUE of each campaign.
- **EXPECTED COLUMNS**:
  1. **Source Campaign**: Show the name of the campaign that generated this booking (Link to `Appointment.campaignId`).
  2. **Topic / Interest**: Display the `Appointment.serviceInterest` (e.g., "Property Inquiry").
  3. **History Notes**: The `Appointment.notes` field now contains important history (e.g., *"Rescheduled via AI (Prev: 24/03/2026)"*). Please ensure this column is wide enough to read or has a tooltip.

---

## 🏷️ 3. Leads (Contacts) View (Auto-Categorization)
The system now handles tagging **autonomously**.
- **EXPECTATION**: The frontend should display the **Auto-Applied Tags**.
- **LOGIC**: When a user replies to a "Project Alpha" campaign, the backend instantly tags them: `"Project Alpha Campaign"`.
- **USE CASE**: This allows Admins to filter their leads by campaign source immediately.

---

## 🗓️ 4. Calendar View (Smart Rescheduling)
The AI now handles rescheduling **live** via chat.
- **EXPECTATION**: The frontend should listen for **Real-Time Updates** via the WebSocket or Polling.
- **LOGIC**: If an AI reschedules an appointment, the entry in your dashboard/calendar will **MOVE** automatically and update the notes. No action is required by the human admin.

---

## 🧠 Summary of Values for Frontend Mapping
| Backend Variable | Mapping Name | Location |
| :--- | :--- | :--- |
| `activeCampaignId` | Source Campaign | Conversation & Appointment List |
| `serviceInterest` | Lead Interest Topic | Campaign Form & Appointment List |
| `campaignId` | Attribution ID | Appointment Record |

---
**Senior Developer Note**: The backend is now "Robust" at extracting this data even if the AI's formatting varies. Please focus on making these fields clear and intuitive for the business owners.
