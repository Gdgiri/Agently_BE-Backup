# 📅 Appointments & Staff Integration Guide (v1.0)
This guide outlines the backend interface for the new **Kanban Board**, **Calendar View**, and **Staff Assignment** modules.

---

### 🚀 1. Staff Management (`/api/staff`)
Use these endpoints to populate the "Assignee" dropdowns in your Kanban and Appointment forms.

#### **GET /api/staff**
- **Purpose**: Fetch all active staff members for the current tenant.
- **Success Payload**:
```json
{
  "success": true,
  "data": [
    {
      "id": "uuid-123",
      "name": "Jane Doe",
      "phoneNumber": "+919876543210",
      "isActive": true,
      "_count": {
        "appointments": 12,
        "mapLeads": 5
      }
    }
  ]
}
```

#### **POST /api/staff**
- **Payload**: `{ "name": "...", "phoneNumber": "...", "role": "..." }`
- **Purpose**: Onboard a new staff member.

---

### 🏗️ 2. Appointment Workflow (`/api/appointments`)
Optimized for **Kanban Drag-and-Drop** and **Calendar** views.

#### **PATCH /api/appointments/:id**
- **Purpose**: Update status or move cards between columns/staff.
- **Critical Payload**:
```json
{
  "status": "CONFIRMED",
  "staffId": "uuid-456" // or null for "Unassigned"
}
```
- **Senior Implementation**: Passing `null` to `staffId` will correctly move the card to the "General Pool."

---

### 💼 3. Lead Follow-Up Assignment (`/api/leads`)
Connects the Google Maps Discovery engine to your sales team.

#### **PATCH /api/leads/:leadId**
- **Purpose**: Assign a discovered lead to a salesperson.
- **Payload**:
```json
{
  "staffId": "uuid-123",
  "status": "IN_PROGRESS"
}
```

---

### 🚦 4. Feature Governance (The "Brain" Toggle)
The frontend must provide a toggle in **Bot Studio > Settings** for "Enable AI Appointments."

#### **PATCH /api/bot-studio/settings**
- **Field**: `useAppointments: boolean`
- **Backend Logic**: If `false`, the AI bot will **never** suggest or discuss booking appointments with customers.

---

### 💡 Implementation Tips for Frontend
1. **Optimistic UI**: Use `framer-motion` for transitions while the `PATCH` request is in flight.
2. **Date Handling**: Send all dates as **ISO 8601 strings** (e.g., `2024-03-21T14:30:00Z`).
3. **Unassigned Column**: Render a default column for all `null` `staffId` records to keep the board clean.

---
**Prepared by Senior Backend Architect**
**Agently Core Team**
