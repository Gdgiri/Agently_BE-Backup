import prisma from '../config/database';
import { chatService } from './chatService';
import { paymentService } from './paymentService';

interface ShopSession {
  step: 'TYPE' | 'CATEGORY' | 'PRODUCT' | 'DATE' | 'TIME' | 'CONFIRM' | 'PAYMENT_CHOICE';
  selectedType?: string;
  selectedCategoryId?: string;
  selectedProductId?: string;
  selectedDate?: string; // YYYY-MM-DD
  selectedTime?: string; // HH:mm
  lastMenuItems?: string[]; // IDs of the last sent options (for numeric selection fallback)
  pendingMetadata?: any; // To store booking data during payment choice
}

/**
 * ShopFlowService — Handles a WhatsApp-native hierarchical product discovery flow.
 * Flow: Greeting → Types → Categories → Products → Booking Confirmation
 *
 * Sessions are stored in memory. They survive until the user completes or cancels.
 */
export class ShopFlowService {
  private sessions = new Map<string, ShopSession>();

  private getActionVerb(type?: string): string {
    const t = (type || '').toLowerCase();
    if (t.includes('apartment') || t.includes('house') || t.includes('commercial')) return 'Visit';
    if (t.includes('car') || t.includes('bike')) return 'Test';
    if (t.includes('electronics') || t.includes('retailer')) return 'Buy';
    return 'Explore';
  }

  /**
   * Helper to format raw product descriptions into clean bullet points.
   * Logic: Detects 2-line pairs (Key\nValue) and converts them to: • *Key:* Value
   */
  private formatDescription(raw?: string | null): string {
    if (!raw) return '';
    const lines = raw.split('\n').map(l => l.trim()).filter(Boolean);
    const formatted: string[] = [];
    
    for (let i = 0; i < lines.length; i++) {
        // If the next line exists, combine them as a key-value pair
        if (i + 1 < lines.length && lines[i].length < 20 && !lines[i].includes(':')) {
            formatted.push(`• *${lines[i]}:* ${lines[i+1]}`);
            i++; // Skip the next line as it's already used as the value
        } else {
            // Otherwise, just treat it as a single line with a bullet
            formatted.push(`• ${lines[i]}`);
        }
    }
    
    return formatted.join('\n');
  }

  private async findStaffByAgentName(tenantId: string, agentName: string) {
    if (!agentName) return null;
    return prisma.staff.findFirst({
        where: { tenantId, name: { contains: agentName } }
    });
  }

  private async getLeastBusyStaffMember(tenantId: string) {
    const staff = await prisma.staff.findMany({
      where: { tenantId, isActive: true }
    });

    if (staff.length === 0) return null;
    if (staff.length === 1) return staff[0];

    // Count scheduled appointments for each staff member
    const counts = await Promise.all(staff.map(async (s) => {
      const apptCount = await (prisma as any).appointment.count({
        where: { staffId: s.id, status: 'SCHEDULED' }
      });
      return { staff: s, count: apptCount };
    }));

    // Return the staff member with the minimum appointment count
    return counts.reduce((prev, curr) => prev.count <= curr.count ? prev : curr).staff;
  }

  private async notifyAgent(tenantId: string, staff: any, customer: any, product: any, extraInfo?: string) {
    if (!staff || !staff.phoneNumber) {
        console.warn(`[ShopFlow] No phone number for staff ${staff?.name || 'unknown'}`);
        return;
    }

    const message = `🚀 *New ${extraInfo ? 'Visit' : 'Order'}!* \n\n👤 *Customer:* ${customer.name || 'Unknown'}\n📞 *Phone:* ${customer.phoneNumber}\n🏷️ *Product:* ${product.title}${extraInfo ? `\n📅 *Details:* ${extraInfo}` : ''}\n\n_Please follow up as soon as possible!_`;

    await chatService.sendMessageToPhone(staff.phoneNumber, message, tenantId);
  }

  private key(tenantId: string, contactId: string) {
    return `${tenantId}:${contactId}`;
  }

  hasActiveSession(tenantId: string, contactId: string): boolean {
    return this.sessions.has(this.key(tenantId, contactId));
  }

  clearSession(tenantId: string, contactId: string) {
    this.sessions.delete(this.key(tenantId, contactId));
  }

  getSession(tenantId: string, contactId: string): ShopSession | undefined {
    return this.sessions.get(this.key(tenantId, contactId));
  }

  /**
   * Step 0: Triggered by any greeting message. Sends available product types.
   */
  async handleGreeting(tenantId: string, conversationId: string, contactId: string): Promise<boolean> {
    const typesRaw = await prisma.product.findMany({
      where: { tenantId, status: 'Active', type: { not: null } },
      distinct: ['type'],
      select: { type: true },
      orderBy: { type: 'asc' }
    });

    const types = typesRaw.map((t: any) => t.type).filter(Boolean) as string[];

    if (types.length === 0) return false; // No products configured — fall through to AI

    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } });
    
    const welcomeText = `👋 Welcome to *${tenant?.name || 'our store'}*!\n\nWhat are you looking for today? Please choose a category below:`;

    const menuIds = types.slice(0, 10).map(t => `shop_type_${t}`);
    this.sessions.set(this.key(tenantId, contactId), { step: 'TYPE', lastMenuItems: menuIds });

    if (types.length <= 3) {
      await chatService.sendMessage(conversationId, welcomeText, 'INTERACTIVE_BUTTON', tenantId, {
        buttons: types.map(t => {
          const verb = this.getActionVerb(t);
          const title = `${verb} ${t}`.substring(0, 20);
          return { id: `shop_type_${t}`, title };
        })
      });
    } else {
      const rows = types.slice(0, 10).map(t => {
        const verb = this.getActionVerb(t);
        return { 
          id: `shop_type_${t}`, 
          title: `${verb} ${t}`.substring(0, 24), 
          description: `Explore our collection`.substring(0, 72) 
        };
      });
      
      if (rows.length === 0) return false;

      await chatService.sendMessage(conversationId, welcomeText, 'INTERACTIVE_LIST', tenantId, {
        buttonName: 'Browse',
        sections: [{
          title: 'Available Categories',
          rows
        }]
      });
    }

    return true;
  }

  /**
   * Step 1: User selected a Type. Show sub-categories or products directly.
   */
  async handleTypeSelection(tenantId: string, conversationId: string, contactId: string, selectedType: string): Promise<boolean> {
    const categories = await (prisma as any).category.findMany({
      where: { tenantId, type: selectedType },
      orderBy: { name: 'asc' }
    });

    const menuIds = categories.slice(0, 10).map((c: any) => `shop_cat_${c.id}`);
    this.sessions.set(this.key(tenantId, contactId), { 
      step: 'CATEGORY', 
      selectedType,
      lastMenuItems: menuIds
    });

    if (categories.length === 0) {
      // No categories configured, skip directly to products
      return this.handleCategorySelection(tenantId, conversationId, contactId, null, selectedType);
    }

    const text = `You selected *${selectedType}*. 🎯\n\nNow choose a sub-category:`;

    if (categories.length <= 3) {
      await chatService.sendMessage(conversationId, text, 'INTERACTIVE_BUTTON', tenantId, {
        buttons: categories.slice(0, 3).map((c: any) => {
          const verb = this.getActionVerb(selectedType);
          return { id: `shop_cat_${c.id}`, title: `${verb} ${c.name}`.substring(0, 20) };
        })
      });
    } else {
      const rows = categories.slice(0, 10)
        .filter((c: any) => !!c.name)
        .map((c: any) => {
          const verb = this.getActionVerb(selectedType);
          return {
            id: `shop_cat_${c.id}`,
            title: `${verb} ${c.name}`,
            description: `View available products`
          };
        });

      if (rows.length === 0) {
        return this.handleCategorySelection(tenantId, conversationId, contactId, null, selectedType);
      }

      await chatService.sendMessage(conversationId, text, 'INTERACTIVE_LIST', tenantId, {
        buttonName: 'Select Category',
        sections: [{
          title: `${selectedType} Sub-Categories`,
          rows
        }]
      });
    }

    return true;
  }

  /**
   * Step 2: User selected a Category. Show products in that category.
   */
  async handleCategorySelection(tenantId: string, conversationId: string, contactId: string, categoryId: string | null, typeOverride?: string): Promise<boolean> {
    const session = this.getSession(tenantId, contactId);
    const type = typeOverride || session?.selectedType;

    this.sessions.set(this.key(tenantId, contactId), {
      step: 'PRODUCT',
      selectedType: type,
      selectedCategoryId: categoryId || undefined
    });

    const products = await prisma.product.findMany({
      where: {
        tenantId,
        status: 'Active',
        ...(type ? { type } : {}),
        ...(categoryId ? { categoryId } : {})
      },
      take: 10,
      orderBy: { createdAt: 'desc' }
    });

    if (products.length === 0) {
      await chatService.sendMessage(
        conversationId,
        '😔 No products available in this category right now. Please check back later!',
        'TEXT',
        tenantId
      );
      this.clearSession(tenantId, contactId);
      return true;
    }

    let headerText = type ? `Here are our *${type}* products:` : 'Here are our available products:';
    
    if (categoryId) {
      const category = await (prisma as any).category.findFirst({ where: { id: categoryId, tenantId } });
      if (category) {
        headerText = `Here are our *${category.name}* products:`;
      }
    }

    const menuIds = products.slice(0, 10).map(p => `shop_prod_${p.id}`);
    this.sessions.set(this.key(tenantId, contactId), {
      step: 'PRODUCT',
      selectedType: type,
      selectedCategoryId: categoryId || undefined,
      lastMenuItems: menuIds
    });

    const rows = products.slice(0, 10).map((p: any) => ({
      id: `shop_prod_${p.id}`,
      title: p.title.substring(0, 24),
      description: `${p.currency} ${Number(p.price).toLocaleString()}`
    }));

    if (rows.length === 0) return true;

    await chatService.sendMessage(conversationId, `${headerText}\n\nTap to view details and book 👇`, 'INTERACTIVE_LIST', tenantId, {
      buttonName: 'View Products',
      sections: [{
        title: 'Available Products',
        rows
      }]
    });

    return true;
  }

  /**
   * Helper to determine if a product type requires a direct order or an appointment.
   */
  private getTypeAction(type?: string): 'ORDER' | 'APPOINTMENT' {
    const appointmentTypes = ['apartment', 'house', 'villa', 'commercial', 'car reseller', 'bike reseller', 'real estate', 'property'];
    const normalized = (type || '').toLowerCase().trim();
    
    // Check if it's explicitly one of our appointment types
    const isAppointment = appointmentTypes.some(t => normalized.includes(t));
    return isAppointment ? 'APPOINTMENT' : 'ORDER';
  }

  /**
   * Helper to get the correct term for an appointment (Visit vs Test Drive)
   */
  private getAppointmentTerm(type?: string): string {
    const t = (type || '').toLowerCase();
    if (t.includes('car') || t.includes('bike')) return 'Test Drive';
    return 'Visit';
  }

  /**
   * Step 3: User selected a Product. Show detail and confirm booking.
   */
  async handleProductSelection(tenantId: string, conversationId: string, contactId: string, productId: string): Promise<boolean> {
    const product = await prisma.product.findFirst({ where: { id: productId, tenantId } });

    if (!product) {
      await chatService.sendMessage(conversationId, 'Sorry, that product is no longer available.', 'TEXT', tenantId);
      this.clearSession(tenantId, contactId);
      return true;
    }

    this.sessions.set(this.key(tenantId, contactId), {
      ...this.getSession(tenantId, contactId),
      step: 'CONFIRM',
      selectedProductId: productId
    });

    const typeAction = this.getTypeAction(product.type || product.category || undefined);
    const term = this.getAppointmentTerm(product.type || product.category || undefined);
    
    // Check for linked PDF/Knowledge Sources
    const sources = await (prisma as any).ragSource.findMany({
      where: { productId, tenantId, status: 'PROCESSED' }
    });

    const desc = product.description ? `\n\n📝 *Description:*\n${this.formatDescription(product.description)}` : '';
    const location = (product as any).metadata?.location ? `\n📍 *Location:* ${(product as any).metadata.location}` : '';
    const priceText = `💰 *Price:* ${product.currency} ${Number(product.price).toLocaleString()}`;
    
    // 🛡️ Multi-Message & Image Format Strategy for Meta compatibility
    const fullText = `*${product.title}*\n\n${priceText}${location}${desc}`;
    
    // Check if the image format is modern (often fails as an interactive header)
    const isModernImage = product.imageUrl?.toLowerCase().match(/\.(webp|avif)$/);
    
    let confirmText = "";
    
    if (fullText.length > 1000) {
        // Step 1: Send the full description as a standard message first
        await chatService.sendMessage(conversationId, fullText, 'TEXT', tenantId);
        // Step 2: Prepare a short "Action Card" for the buttons
        confirmText = `*${product.title}*\n\nReady to proceed? What would you like to do?`;
    } else {
        // Step 1: Combine into one message if it's short enough
        confirmText = `${fullText}\n\nWhat would you like to do?`;
    }

    // 📸 MODERATED IMAGE DELIVERY:
    // If it's a modern format (WebP/AVIF), send as a separate message first.
    // This is more reliable than using it as an interactive header.
    if (isModernImage && product.imageUrl) {
        console.log(`[ShopFlow] 📸 Sending Modern Image (${product.imageUrl}) as separate message for stability.`);
        await chatService.sendMessage(conversationId, "", 'IMAGE', tenantId, { 
            mediaUrl: product.imageUrl 
        });
    }

    const buttons: any[] = [];
    
    // 📖 View Specs Button (if PDF exists)
    if (sources.length > 0) {
      buttons.push({ id: `shop_specs_${productId}`, title: '📖 View Full Specs' });
    }

    // Main Action Button
    if (typeAction === 'APPOINTMENT') {
      buttons.push({ id: `shop_confirm_${productId}`, title: `📅 Book ${term}` });
    } else {
      buttons.push({ id: `shop_confirm_${productId}`, title: '🛒 Order Now' });
    }

    buttons.push({ id: 'shop_back', title: '🔙 Back' });

    // Update session with menu items for numeric fallback
    this.sessions.set(this.key(tenantId, contactId), {
      ...this.getSession(tenantId, contactId) as ShopSession,
      lastMenuItems: buttons.map(b => b.id)
    });

    // 🛡️ HEADER IMAGE GUARD: 
    // Only use as a header if it's NOT a modern/failing format.
    const headerImageUrl = isModernImage ? undefined : (product.imageUrl || undefined);
    const headerType = isModernImage ? undefined : (product.imageUrl ? 'IMAGE' : undefined);

    await chatService.sendMessage(conversationId, confirmText, 'INTERACTIVE_BUTTON', tenantId, {
      buttons,
      mediaUrl: headerImageUrl,
      headerType: headerType
    });

    return true;
  }

  /**
   * Step 3.5: User wants to see specs from PDF
   */
  async handleViewSpecs(tenantId: string, conversationId: string, contactId: string, productId: string): Promise<boolean> {
    const sources = await (prisma as any).ragSource.findMany({
      where: { productId, tenantId },
      include: { chunks: { take: 5, orderBy: { index: 'asc' } } }
    });

    if (sources.length === 0) {
      return this.handleProductSelection(tenantId, conversationId, contactId, productId);
    }

    let specsText = `📖 *Technical Specifications*\n_Extracted from product documents_\n\n`;
    
    for (const source of sources) {
      const content = source.chunks.map((c: any) => c.content).join('\n\n');
      specsText += content.substring(0, 800);
      if (content.length > 800) specsText += '...';
    }

    const product = await prisma.product.findFirst({ where: { id: productId, tenantId } });
    const typeAction = this.getTypeAction(product?.type || product?.category || undefined);
    const term = this.getAppointmentTerm(product?.type || product?.category || undefined);

    const buttons = [
      { id: `shop_confirm_${productId}`, title: typeAction === 'APPOINTMENT' ? `📅 Book ${term}` : '🛒 Order Now' },
      { id: `shop_prod_${productId}`, title: '🔙 Back to Product' }
    ];

    // Update session with menu items for numeric fallback
    this.sessions.set(this.key(tenantId, contactId), {
      ...this.getSession(tenantId, contactId) as ShopSession,
      lastMenuItems: buttons.map(b => b.id)
    });

    await chatService.sendMessage(conversationId, specsText, 'INTERACTIVE_BUTTON', tenantId, { buttons });
    return true;
  }

  /**
   * Step 3A: Show Date Selection for Appointments
   */
  async handleDateSelection(tenantId: string, conversationId: string, contactId: string): Promise<boolean> {
    const session = this.getSession(tenantId, contactId);
    if (!session || !session.selectedProductId) return false;

    this.sessions.set(this.key(tenantId, contactId), { ...session, step: 'DATE' });

    const product = await prisma.product.findFirst({ where: { id: session.selectedProductId, tenantId } });
    const term = this.getAppointmentTerm(product?.type || product?.category || undefined);

    const dates = [];
    const today = new Date();
    for (let i = 1; i <= 7; i++) {
        const d = new Date(today);
        d.setDate(today.getDate() + i);
        dates.push({
            id: `shop_date_${d.toISOString().split('T')[0]}`,
            title: d.toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short' }),
            description: `${term} on ${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long' })}`
        });
    }

    // Update session with menu items for numeric fallback
    this.sessions.set(this.key(tenantId, contactId), { 
      ...session, 
      lastMenuItems: dates.map(d => d.id) 
    });

    await chatService.sendMessage(conversationId, `📅 *Select a Date for your ${term}*\n\nPlease choose a preferred date from the list below:`, 'INTERACTIVE_LIST', tenantId, {
        buttonName: 'Choose Date',
        sections: [{ title: 'Available Dates', rows: dates }]
    });

    return true;
  }

  /**
   * Step 3B: Show Time Selection for Appointments
   */
  async handleTimeSelection(tenantId: string, conversationId: string, contactId: string, selectedDate: string): Promise<boolean> {
    const session = this.getSession(tenantId, contactId);
    if (!session) return false;

    this.sessions.set(this.key(tenantId, contactId), { ...session, step: 'TIME', selectedDate });

    const slots = [
        { id: 'shop_time_09:00', title: '09:00 AM' },
        { id: 'shop_time_10:00', title: '10:00 AM' },
        { id: 'shop_time_11:00', title: '11:00 AM' },
        { id: 'shop_time_12:00', title: '12:00 PM' },
        { id: 'shop_time_14:00', title: '02:00 PM' },
        { id: 'shop_time_15:00', title: '03:00 PM' },
        { id: 'shop_time_16:00', title: '04:00 PM' },
        { id: 'shop_time_17:00', title: '05:00 PM' },
        { id: 'shop_time_18:00', title: '06:00 PM' }
    ];

    const dateFormatted = new Date(selectedDate).toLocaleDateString('en-IN', { dateStyle: 'medium' });

    // Update session with menu items for numeric fallback
    this.sessions.set(this.key(tenantId, contactId), { 
      ...this.getSession(tenantId, contactId) as ShopSession, 
      step: 'TIME', 
      selectedDate,
      lastMenuItems: slots.map(s => s.id)
    });

    await chatService.sendMessage(conversationId, `⏰ *Select a Time for ${dateFormatted}*\n\nPlease choose a convenient time slot:`, 'INTERACTIVE_LIST', tenantId, {
        buttonName: 'Choose Time',
        sections: [{ 
            title: 'Available Slots', 
            rows: slots.map(s => ({ id: s.id, title: s.title, description: '1 Hour Session' })) 
        }]
    });

    return true;
  }

  /**
   * Step 3C: Final Review for Appointments
   */
  async handleAppointmentReview(tenantId: string, conversationId: string, contactId: string, selectedTime: string): Promise<boolean> {
    const session = this.getSession(tenantId, contactId);
    if (!session || !session.selectedProductId || !session.selectedDate) return false;

    this.sessions.set(this.key(tenantId, contactId), { ...session, step: 'CONFIRM', selectedTime });

    const product = await prisma.product.findFirst({ where: { id: session.selectedProductId, tenantId } });
    if (!product) return false;

    const term = this.getAppointmentTerm(product.type || product.category || undefined);
    const dateFormatted = new Date(session.selectedDate).toLocaleDateString('en-IN', { dateStyle: 'medium' });
    const confirmText = `🔔 *Appointment Summary*\n\n📍 *Subject:* ${product.title}\n📅 *Date:* ${dateFormatted}\n⏰ *Time:* ${selectedTime}\n\nWould you like to confirm this ${term.toLowerCase()}?`;

    const buttons = [
      { id: `shop_confirm_${product.id}`, title: `✅ Confirm ${term}` },
      { id: 'shop_back', title: '🔙 Change Time' },
      { id: 'shop_cancel', title: '❌ Cancel' }
    ];

    // Update session with menu items for numeric fallback
    this.sessions.set(this.key(tenantId, contactId), {
      ...this.getSession(tenantId, contactId) as ShopSession,
      step: 'CONFIRM',
      selectedTime,
      lastMenuItems: buttons.map(b => b.id)
    });

    await chatService.sendMessage(conversationId, confirmText, 'INTERACTIVE_BUTTON', tenantId, {
      buttons
    });

    return true;
  }

  /**
   * Step 4: User confirmed booking. Create order or appointment and send confirmation.
   */
  /**
   * Step 4: User confirmed booking. Create order or appointment and send confirmation.
   */
  async handleConfirmation(tenantId: string, conversationId: string, contactId: string, productId: string): Promise<boolean> {
    const product = await prisma.product.findFirst({ where: { id: productId, tenantId } });

    if (!product) {
      this.clearSession(tenantId, contactId);
      return true;
    }

    const typeAction = this.getTypeAction(product.type || product.category || undefined);
    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });

    // 💰 CHECK FOR ADVANCE PAYMENT REQUIREMENT
    const requiresAdvance = (typeAction === 'ORDER' && tenant?.requiresOrderAdvance) || (typeAction === 'APPOINTMENT' && tenant?.requiresBookingAdvance);
    const advanceAmount = typeAction === 'ORDER' ? tenant?.orderAdvanceAmount : tenant?.bookingAdvanceAmount;

    if (requiresAdvance && advanceAmount && Number(advanceAmount) > 0) {
      const session = this.getSession(tenantId, contactId);
      const metadata = {
        productId,
        typeAction,
        productTitle: product.title,
        selectedDate: session?.selectedDate,
        selectedTime: session?.selectedTime,
        conversationId
      };

      // Direct Razorpay Initiation
      return this.initiatePayment(tenantId, conversationId, contactId, Number(advanceAmount), metadata);
    }

    // 🚀 NO ADVANCE -> PROCEED TO BOOKING
    return this.completeBooking(tenantId, conversationId, contactId, product);
  }

  /**
   * Final step after payment webhook or if no advance is needed.
   */
  async completeBookingAfterPayment(tenantId: string, contactId: string, productId: string, metadata: any) {
    const product = await prisma.product.findFirst({ where: { id: productId, tenantId } });
    if (!product) return;

    return this.completeBooking(tenantId, metadata.conversationId, contactId, product, metadata);
  }

  private async completeBooking(tenantId: string, conversationId: string, contactId: string, product: any, metadata?: any) {
    const typeAction = this.getTypeAction(product.type || product.category || undefined);
    const agentName = (product.metadata as any)?.agent;
    
    // 🛡️ SMART ROUND-ROBIN: Priority 1: Manual Metadata | Priority 2: Least Busy Staff
    let staff = await this.findStaffByAgentName(tenantId, agentName);
    if (!staff) {
      staff = await this.getLeastBusyStaffMember(tenantId);
      console.log(`[ShopFlow][SmartAssignment] Assigned to least busy staff: ${staff?.name || 'none'}`);
    }

    const customer = await prisma.contact.findUnique({ where: { id: contactId } });

    // Auto-Assign Staff
    if (staff) {
      await prisma.contact.update({
        where: { id: contactId },
        data: { assignedStaffId: staff.id }
      });
    }

    const displayName = staff?.name || agentName || 'Our team';

    if (typeAction === 'ORDER') {
      const order = await (prisma as any).order.create({
        data: {
          tenantId,
          contactId,
          staffId: staff?.id || undefined,
          totalAmount: product.price,
          status: 'PENDING',
          paymentStatus: metadata ? 'PAID' : 'PENDING',
          items: { create: [{ productName: product.title, quantity: 1, price: product.price }] }
        }
      });

      await chatService.sendMessage(
        conversationId,
        `🎉 *Booking Confirmed!*\n\n✅ *${product.title}*\n💰 ${product.currency} ${Number(product.price).toLocaleString()}\n📋 Order ID: #${order.id.substring(0, 8).toUpperCase()}\n\n${displayName !== 'Our team' ? `Our agent *${displayName}*` : 'Our team'} will contact you shortly. Thank you! 🙏`,
        'TEXT',
        tenantId
      );

      if (staff && customer) await this.notifyAgent(tenantId, staff, customer, product);
    } else {
      const session = metadata || this.getSession(tenantId, contactId);
      const startTime = new Date(session?.selectedDate || new Date());
      const term = this.getAppointmentTerm(product.type || product.category || undefined);

      await (prisma as any).appointment.create({
        data: {
          tenantId,
          contactId,
          staffId: staff?.id || undefined,
          startTime,
          endTime: new Date(startTime.getTime() + 60 * 60 * 1000),
          serviceInterest: `${term}: ${product.title}`,
          status: 'SCHEDULED'
        }
      });

      await chatService.sendMessage(
        conversationId,
        `🎉 *Appointment Confirmed!*\n\n✅ *${product.title}*\n📅 Date: ${startTime.toLocaleDateString()}\n⏰ Time: ${session?.selectedTime}\n\n${displayName !== 'Our team' ? `Your specialist *${displayName}*` : 'Our team'} is looking forward to seeing you! 👋`,
        'TEXT',
        tenantId
      );

      if (staff && customer) await this.notifyAgent(tenantId, staff, customer, product, `${startTime.toLocaleDateString()} @ ${session?.selectedTime}`);
    }

    if (!metadata) this.clearSession(tenantId, contactId);
    return true;
  }

  /**
   * Internal helper to generate Razorpay link
   */
  private async initiatePayment(tenantId: string, conversationId: string, contactId: string, amount: number, metadata: any) {
    console.log(`[ShopFlow] 💰 Initiating Razorpay payment for ${amount}...`);
    const response: any = await paymentService.createBookingPaymentLink(tenantId, contactId, amount, metadata);

    const paymentUrl = response.short_url;
    const message = `✨ *Final Step: Payment Required*\n\nPlease pay the advance of *INR ${amount.toLocaleString()}* using the secure link below:\n\n🔗 ${paymentUrl}\n\n_System: Processing via Razorpay. Your booking will be confirmed automatically once paid._`;

    await chatService.sendMessage(conversationId, message, 'TEXT', tenantId);
    this.clearSession(tenantId, contactId);
    return true;
  }

  async handleBack(tenantId: string, conversationId: string, contactId: string): Promise<boolean> {
    const session = this.getSession(tenantId, contactId);
    if (!session) return false;
    if (session.step === 'CONFIRM' || session.step === 'PRODUCT') {
      if (session.selectedType) return this.handleTypeSelection(tenantId, conversationId, contactId, session.selectedType);
    }
    return this.handleGreeting(tenantId, conversationId, contactId);
  }

  async routeInteraction(tenantId: string, conversationId: string, contactId: string, buttonId: string): Promise<boolean> {
    console.log(`[ShopFlow] 🛍️ Routing: ${buttonId}`);

    if (buttonId.startsWith('shop_type_')) return this.handleTypeSelection(tenantId, conversationId, contactId, buttonId.replace('shop_type_', ''));
    if (buttonId.startsWith('shop_cat_')) return this.handleCategorySelection(tenantId, conversationId, contactId, buttonId.replace('shop_cat_', ''));
    if (buttonId.startsWith('shop_date_')) return this.handleTimeSelection(tenantId, conversationId, contactId, buttonId.replace('shop_date_', ''));
    if (buttonId.startsWith('shop_time_')) return this.handleAppointmentReview(tenantId, conversationId, contactId, buttonId.replace('shop_time_', ''));
    if (buttonId.startsWith('shop_prod_')) return this.handleProductSelection(tenantId, conversationId, contactId, buttonId.replace('shop_prod_', ''));
    if (buttonId.startsWith('shop_specs_')) return this.handleViewSpecs(tenantId, conversationId, contactId, buttonId.replace('shop_specs_', ''));
    if (buttonId.startsWith('shop_confirm_')) {
      const productId = buttonId.replace('shop_confirm_', '');
      const product = await prisma.product.findFirst({ where: { id: productId, tenantId } });
      if (this.getTypeAction(product?.type || product?.category || undefined) === 'APPOINTMENT' && !this.getSession(tenantId, contactId)?.selectedTime) {
        return this.handleDateSelection(tenantId, conversationId, contactId);
      }
      return this.handleConfirmation(tenantId, conversationId, contactId, productId);
    }

    if (buttonId === 'shop_back') return this.handleBack(tenantId, conversationId, contactId);
    if (buttonId === 'shop_cancel') {
      this.clearSession(tenantId, contactId);
      await chatService.sendMessage(conversationId, '👍 No problem! Browse again anytime.', 'TEXT', tenantId);
      return true;
    }
    return false;
  }

  /**
   * Handle numeric selection (1, 2, 3) for channels using text-based menu fallbacks.
   */
  async handleNumericInput(tenantId: string, conversationId: string, contactId: string, input: string): Promise<boolean> {
    const session = this.getSession(tenantId, contactId);
    if (!session || !session.lastMenuItems) return false;

    const num = parseInt(input.trim());
    if (isNaN(num) || num < 1 || num > session.lastMenuItems.length) {
      return false;
    }

    const selectedId = session.lastMenuItems[num - 1];
    console.log(`[ShopFlow] 🔢 Numeric input ${num} resolved to ID: ${selectedId}`);
    
    return this.routeInteraction(tenantId, conversationId, contactId, selectedId);
  }
}

export const shopFlowService = new ShopFlowService();
