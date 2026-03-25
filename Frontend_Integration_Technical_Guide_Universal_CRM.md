# 🚀 Technical Integration Guide: Universal Products & CRM Intelligence
**Version:** 2.0 (Senior Developer Specification)
**Status:** BACKEND IMPLEMENTED | FRONTEND SYNC REQUIRED

This document provides the technical blueprints for integrating the new **Universal Product Architecture** and **Intelligent CRM Logic** into the Agently Frontend.

---

## **1. 🏢 Universal Product Model (Global Business Support)**

We have replaced separate "Property" and "Car" tables with a single, infinitely flexible **`Product` model**. This allows support for any industry (Real Estate, Automotive, B2B, Services) within the same table.

### **API: `GET /api/v1/products`**
The backend now returns a dynamic **`metadata` JSON object** for industry-specific fields.

#### **Real Estate (Apartment/House) Example:**
```json
{
  "id": "prod_01",
  "title": "Downtown 3BR Apartment",
  "category": "Apartment",
  "price": 4500.0,
  "metadata": {
    "bedrooms": 3,
    "bathrooms": 2,
    "sqft": 1250,
    "floor_number": 12,
    "has_gym": true
  }
}
```

#### **Automotive (Car) Example:**
```json
{
  "id": "prod_02",
  "title": "2022 Tesla Model 3",
  "category": "Car",
  "price": 38000.0,
  "metadata": {
    "yearBuilt": 2022,
    "mileage": 15000,
    "fuel_type": "Electric",
    "transmission": "Automatic"
  }
}
```

### **Frontend Recommendation:**
- Use a **Category Switcher** on the "Add Product" screen.
- When `category === 'Apartment'`, show fields for `bedrooms`, `bathrooms`, `sqft`.
- Package any extra fields into the `metadata` object in your `POST/PUT` payload.

---

## **2. 📈 Intelligent CRM & Lead Management**

Lead staging is now **autonomous**. The backend automatically promotes leads based on appointment status.

### **Lead Stages Flow (Backend-Calculated):**
| Event | Calculated `leadStage` |
| :--- | :--- |
| First Contact | `NEW` |
| AI Detected Booking Intent | `HOT_LEAD` |
| Appointment Scheduled/Confirmed | `VIEWING_SCHEDULED` |
| Deal Won / Payment Received | `CLOSED_WON` |
| No Response / Appointment Cancelled | `LOST` |

### **API: `GET /api/v1/contacts`**
New fields available for rich rendering in the CRM dashboard:
- `leadStage`: (e.g., "HOT_LEAD") Use this for color-coding lead rows.
- `serviceInterest`: The specific product or topic the user is inquiring about.
- `assignedStaff`: Object containing `{ id, name }`.
- `sourceCampaign`: Object containing `{ id, name }`.

---

## **3. 🗝️ AI Campaign Keyword Triggers**

The AI now supports **Intent-Based Campaign Attribution**. When a user types a specific keyword, the backend automatically "attaches" the correct campaign to that conversation.

### **The Logic Flow:**
```mermaid
sequenceDiagram
    participant U as User (WhatsApp)
    participant AI as Agently AI
    participant DB as Backend Database
    
    U->>AI: "I am interested in your luxury plots."
    AI->>DB: Scan campaigns for Trigger Keyword: "plots"
    DB-->>AI: Match Found: "Vaan Megam Plots Campaign"
    AI->>DB: Update Conversation: activeCampaignId = "plots_01"
    AI->>DB: Retrieve RAG Knowledge link to "Vaan Megam" Product
    DB-->>AI: Specific Project PDF / Manual
    AI-->>U: "Certainly! Our Vaan Megam luxury plots feature..."
```

---

## **4. 🧠 Product-Specific RAG**

Knowledge is no longer "Global." It is now "Targeted." 

### **Upload Requirement:**
- **Endpoint:** `POST /api/v1/products/:id/knowledge`
- When uploading a PDF or Text for a product, specify the `productId`.
- **Result:** The AI will **strictly ignore** this knowledge unless it is talking about that specific product/category. This prevents the AI from mixing up details from different projects.

---

## **5. 🧭 Implementation Checklist for Frontend**

- [ ] **Contacts UI**: Add a column for `leadStage`.
- [ ] **Contacts UI**: Implement a "Select Staff" dropdown for manual lead assignment to `assignedStaffId`.
- [ ] **Products UI**: Update "Add/Edit Product" to handle the `metadata` JSON object dynamically based on category.
- [ ] **Campaigns UI**: Add a field for `triggerKeywords` (CSV string).

> [!NOTE]
> All backend features are **Live**. Please coordinate with the backend team for any refined JSON schemas in the `metadata` field.
