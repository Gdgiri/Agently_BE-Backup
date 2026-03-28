# 🛒 Frontend Update: Product-RAG & Advance Payment Engine

## 🏢 1. New "Finance & Payments" Settings (Tenant Level)
The **Omni-Brain** now handles automated "Advance Payments" to confirm bookings and orders. 

### **New UI Requirements in Tenant Settings**
Please implement a new "Finance" tab or section in the Tenant Dashboard with these fields:

- **Toggle: Enable Booking Advance** (`requiresBookingAdvance`)
- **Input (Number): Booking Advance Amount** (`bookingAdvanceAmount`)
- **Toggle: Enable Order Advance** (`requiresOrderAdvance`)
- **Input (Number): Order Advance Amount** (`orderAdvanceAmount`)
- **Textarea: Payment Instructions** (`paymentInstructions`)
  - *Example Content*: \"Please pay via GPay/UPI to 987654321, then share a screenshot here.\"

---

## 🛍️ 2. Product Management: Deep RAG Links
Each Product can now have its own specialized "Knowledge Base" (manuals, detailed specs).

### **UI Requirements for Product Edit Screen**
- **Knowledge Sources Section**: Add a list/dropdown to link existing **RAG Sources** (Documents) to the product.
- **Backend Field**: This updates the `productId` on the `RagSource` table.

### **Logic Check**
- When a user selects a document in the Product screen, you will call:
  `PATCH /api/v1/rag/sources/:sourceId` with `{ productId: product.id }`.

---

## 🥗 3. Chat & Conversation View Enhancement
- **AI Intent Badges**: If the AI mentions any Advance Payment, tag the message with a "💳 Advance Requested" badge.
- **Product Context**: In the conversation sidebar, show which "Product Document" is currently active if a product is matched in the conversation.

---

## 🛠️ 4. Technical Endpoint Details (Full RAG CRUD)
Your frontend can now manage the entire knowledge base (Business & Product level) via these endpoints:

1. **GET `/api/v1/rag/sources`**: Returns all knowledge sources for the tenant.
2. **POST `/api/v1/rag/ingest`**: Ingest a new document or URL. (`{ url: "..." }`)
3. **PATCH `/api/v1/rag/sources/:id`**: Update Title, Product Link, or Status. 
   - *Example*: `{ productId: "..." }` to link a doc to a product.
   - *Example*: `{ productId: null }` to turn a product doc into "General Business Knowledge."
4. **DELETE `/api/v1/rag/sources/:id`**: Instantly wipes the source and all associated AI embeddings.

### **Tenant Settings API**
1. **GET `/api/v1/tenant/settings`**: Returns current Advance Payment configs.
2. **PATCH `/api/v1/tenant/settings`**: Update `requiresBookingAdvance`, `bookingAdvanceAmount`, etc.

---

## 💡 5. Knowledge Architecture (For Developers)
- **Business Knowledge (General)**: Display all `RagSource` records where `productId == null` in the "Bot Studio > Master Knowledge" list.
- **Product Knowledge (Specific)**: Display all `RagSource` records where `productId != null` in the "Product Manager > Manuals" tab.

**Mission**: Empower your merchants to earn money *automatically* by letting the AI handle the complex "Advance Payment Negotiation" and "Technical Product Support."
