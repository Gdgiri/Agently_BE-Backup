# 📄 Senior Developer Hand-off: Campaign-Aware AI & Attribution System (v1.2)

## 🎯 System Overview
We have enhanced the AI core to support **Marketing Context Awareness**. This allow businesses (Real Estate, Car Resellers, etc.) to run targeted campaigns where the AI instantly knows the "Subject" of the advertisement and prioritizes relevant knowledge from the RAG (Knowledge Base).

---

## 🛠️ Schema Updates (For Frontend Integration)

### 1. `Campaign` Model
Added **`serviceInterest`** (String?): 
- **Use Case**: When creating a campaign, the frontend should allow the user to define a default interest (e.g., "Vaan Megam Plots").
- **Effect**: All leads from this campaign will be automatically tagged with this interest in the AI's mind.

### 2. `Conversation` Model
Added **`activeCampaignId`** (String?):
- **Effect**: This stores the ID of the campaign the user is currently responding to. The AI uses this to "lock" its attention on the campaign topic.

### 3. `Appointment` Model
Added **`campaignId`** (String?) & **`serviceInterest`** (String?):
- **Display**: The frontend Appointment list should now show the "Source Campaign" and the "Customer Interest".
- **Tracking**: Allows for ROI reporting (e.g., *"Campaign A generated 12 site visits"*).

---

## 🔄 The "Traceback" Logic Flow
The backend handles the following flow automatically when a user replies to a message sent via the **Campaign Broadcaster**:

1.  **Incoming Reply**: Meta sends the message body + `context.id` (the ID of your campaign message).
2.  **Context Matching**: Backend identifies the `campaignId` associated with that message.
3.  **Auto-Tagging**: The user is instantly tagged with the **Campaign Name** on the contact record.
4.  **AI Initialization**: 
    - The conversation is linked to `activeCampaignId`.
    - The AI is fed a **🚨 PRIORITY DIRECTIVE**: "User is responding to [Campaign Name]. Prioritize knowledge about [Service Interest]."
5.  **Autonomous Booking**: 
    - When the AI generates a `[BOOK_APPOINTMENT]` tag, it now automatically includes the `campaignId`.
    - The appointment is saved with source attribution.

---

## 🎨 Frontend Implementation Guidance

### **A. Campaign Creation Form**
- **Action**: Add a new input field: `Default Service Interest`.
- **Placeholder**: "e.g., Luxury Villas Site Visit or Toyota Camry Test Drive".
- **Developer Note**: Save this to the `Campaign.serviceInterest` field.

### **B. Appointment Dashboard**
- **Action**: Update the appointment table/cards to display the source.
- **Logic**: 
  - If `campaignId` exists, fetch and show the Campaign Name (or a "Campaign" icon).
  - Always display the `serviceInterest` in the "Topic" column.

### **C. Leads Dashboard**
- **Action**: You can now filter leads by **Campaign Tags** (which are automatically applied by the backend).

---

## 🚀 Key Benefits (Senior Pitch)
- **Zero Manual Tagging**: Every user coming from an ad is automatically tagged and categorized.
- **Context Locking**: AI doesn't hallucinate or talk about "Old cars" when the user is replying to a "Real Estate" ad.
- **Conversion Tracking**: You can now prove exactly which money spent on campaigns resulted in physically scheduled appointments.

---
**Status**: Backend & AI Logic are **LIVE** and Ready for UI sync.
