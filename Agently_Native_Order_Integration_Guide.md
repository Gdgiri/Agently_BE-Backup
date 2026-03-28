# 📋 Agently Native Order Management (CRUD) for Frontend Team

This document outlines the **Agently-Native Order System** APIs. Following the Senior Developer directive, we have implemented local order persistence in Agently. This ensures orders taken by the AI are stored locally even if external ERPs (Orderly/Workly) are not connected.

---

### **1. Base Configuration**
- **Authentication**: All requests require `Authorization: Bearer <token>`.
- **Tenant Context**: Automatically resolved via token or `x-tenant-id` header.
- **Base URL**: `/api/v1/orders`

---

### **2. Order CRUD Endpoints**

#### **A. List All Orders**
Fetches all orders taken by the AI or created via the dashboard for the current tenant.
- **Endpoint**: `GET /api/v1/orders`
- **Response**:
```json
{
  "success": true,
  "data": [
    {
      "id": "uuid-string",
      "totalAmount": "25000.00",
      "status": "PENDING",
      "createdAt": "2024-04-01T10:00:00Z",
      "contact": { "name": "Anbu", "phoneNumber": "+91X..." },
      "items": [
        { "productName": "Dell Latitude 5490", "quantity": 1, "price": "25000.00" }
      ]
    }
  ]
}
```

#### **B. Get Order Details**
- **Endpoint**: `GET /api/v1/orders/:id`
- **Response**: Full order object including all `OrderItem` records.

#### **C. Update Order Status**
Use this to move an order from `PENDING` to `COMPLETED` or `CANCELLED`.
- **Endpoint**: `PATCH /api/v1/orders/:id/status` (To be added to backend)
- **Payload**: `{ "status": "COMPLETED" }`

---

### **3. AI Order Trigger (Brain Flow)**
When the AI detects a purchase intent, it calls the `omniAppService`. We have updated this to handle **Agently-Native** storage:

1.  **Tag Detection**: `[CREATE_ORDER: items="...", total="...", address="..."]`
2.  **Logic**:
    *   Creates a record in the `Order` table.
    *   Creates records in the `OrderItem` table.
    *   Updates the `Contact` address if provided.
3.  **Frontend Notification**: The frontend can listen for `SystemEvents.ORDER_CREATED` or poll the order list to show "New Order" notifications.

---

### **4. Database Architecture (Ref)**
Frontend developers should be aware of these two primary tables:
- **`Order`**: Parent record with `tenantId`, `contactId`, and `totalAmount`.
- **`OrderItem`**: Child records with `productName` and `quantity`.

---

### **🚀 Frontend TO-DO List**
- [ ] Implement an **Order Management Screen** to list and view orders.
- [ ] Add a **Status Toggle** (Pending/Completed) to manage the direct orders.
- [ ] (Optional) Implement a "Print Receipt" view using the local order data.

> [!IMPORTANT]
> This system works **independently** of Orderly/Workly. If those external apps are connected later, the Agently order will *also* sync to them (Dual-Write), ensuring zero data loss across systems.
