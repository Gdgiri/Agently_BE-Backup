import prisma from '../config/database';
import { chatService } from './chatService';

interface ShopSession {
  step: 'TYPE' | 'CATEGORY' | 'PRODUCT' | 'DATE' | 'TIME' | 'CONFIRM';
  selectedType?: string;
  selectedCategoryId?: string;
  selectedProductId?: string;
  selectedDate?: string; // YYYY-MM-DD
  selectedTime?: string; // HH:mm
}

/**
 * ShopFlowService — Handles a WhatsApp-native hierarchical product discovery flow.
 * Flow: Greeting → Types → Categories → Products → Booking Confirmation
 *
 * Sessions are stored in memory. They survive until the user completes or cancels.
 */
export class ShopFlowService {
  private sessions = new Map<string, ShopSession>();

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
      where: { tenantId, status: 'ACTIVE', type: { not: null } },
      distinct: ['type'],
      select: { type: true },
      orderBy: { type: 'asc' }
    });

    const types = typesRaw.map((t: any) => t.type).filter(Boolean) as string[];

    if (types.length === 0) return false; // No products configured — fall through to AI

    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } });
    this.sessions.set(this.key(tenantId, contactId), { step: 'TYPE' });

    const welcomeText = `👋 Welcome to *${tenant?.name || 'our store'}*!\n\nWhat are you looking for today? Please choose a category below:`;

    if (types.length <= 3) {
      await chatService.sendMessage(conversationId, welcomeText, 'INTERACTIVE_BUTTON', tenantId, {
        buttons: types.map(t => ({ id: `shop_type_${t}`, title: t.substring(0, 20) }))
      });
    } else {
      const rows = types.slice(0, 10).map(t => ({ id: `shop_type_${t}`, title: t.substring(0, 24), description: `Explore ${t}` }));
      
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

    this.sessions.set(this.key(tenantId, contactId), { step: 'CATEGORY', selectedType });

    if (categories.length === 0) {
      // No categories configured, skip directly to products
      return this.handleCategorySelection(tenantId, conversationId, contactId, null, selectedType);
    }

    const text = `You selected *${selectedType}*. 🎯\n\nNow choose a sub-category:`;

    if (categories.length <= 3) {
      await chatService.sendMessage(conversationId, text, 'INTERACTIVE_BUTTON', tenantId, {
        buttons: categories.slice(0, 3).map((c: any) => ({ id: `shop_cat_${c.id}`, title: c.name.substring(0, 20) }))
      });
    } else {
      const rows = categories.slice(0, 10)
        .filter((c: any) => !!c.name)
        .map((c: any) => ({
          id: `shop_cat_${c.id}`,
          title: c.name.substring(0, 24),
          description: `Browse ${c.name}`
        }));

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
        status: 'ACTIVE',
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

    const headerText = type ? `Here are our *${type}* products:` : 'Here are our available products:';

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
    const appointmentTypes = ['apartment', 'house', 'commercial', 'car reseller', 'bike reseller'];
    const normalized = (type || '').toLowerCase().trim();
    return appointmentTypes.includes(normalized) ? 'APPOINTMENT' : 'ORDER';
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
    
    if (typeAction === 'APPOINTMENT') {
      return this.handleDateSelection(tenantId, conversationId, contactId);
    }

    this.sessions.set(this.key(tenantId, contactId), {
      ...this.getSession(tenantId, contactId),
      step: 'CONFIRM',
      selectedProductId: productId
    });

    const desc = product.description ? `\n📝 ${product.description.substring(0, 120)}...` : '';
    const location = (product as any).metadata?.location ? `\n📍 ${(product as any).metadata.location}` : '';
    const confirmText = `*${product.title}*\n\n💰 Price: ${product.currency} ${Number(product.price).toLocaleString()}${desc}${location}\n\nWould you like to proceed?`;

    await chatService.sendMessage(conversationId, confirmText, 'INTERACTIVE_BUTTON', tenantId, {
      buttons: [
        { id: `shop_confirm_${productId}`, title: '✅ Book Now' },
        { id: 'shop_back', title: '🔙 Go Back' },
        { id: 'shop_cancel', title: '❌ Cancel' }
      ]
    });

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

    await chatService.sendMessage(conversationId, confirmText, 'INTERACTIVE_BUTTON', tenantId, {
      buttons: [
        { id: `shop_confirm_${product.id}`, title: `✅ Confirm ${term}` },
        { id: 'shop_back', title: '🔙 Change Time' },
        { id: 'shop_cancel', title: '❌ Cancel' }
      ]
    });

    return true;
  }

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

    if (typeAction === 'ORDER') {
      // Create the order logic as is...
      const order = await prisma.order.create({
        data: {
          tenantId,
          contactId,
          totalAmount: product.price,
          status: 'PENDING',
          items: {
            create: [{
              productName: product.title,
              quantity: 1,
              price: product.price
            }]
          }
        }
      });

      await chatService.sendMessage(
        conversationId,
        `🎉 *Booking Confirmed!*\n\n✅ *${product.title}*\n💰 ${product.currency} ${Number(product.price).toLocaleString()}\n📋 Order ID: #${order.id.substring(0, 8).toUpperCase()}\n\nOur team will contact you shortly to confirm your booking. Thank you! 🙏`,
        'TEXT',
        tenantId
      );
    } else {
      const session = this.getSession(tenantId, contactId);
      const timeParts = (session?.selectedTime || '11:00').split(':');
      const startTime = new Date(session?.selectedDate || new Date());
      startTime.setHours(parseInt(timeParts[0]), parseInt(timeParts[1]), 0, 0);
      const endTime = new Date(startTime.getTime() + 60 * 60 * 1000);

      const term = this.getAppointmentTerm(product.type || product.category || undefined);

      const appointment = await (prisma as any).appointment.create({
        data: {
          tenantId,
          contactId,
          startTime,
          endTime,
          serviceInterest: `${term}: ${product.title}`,
          status: 'SCHEDULED',
          notes: `Requested via WhatsApp for ${product.type || product.category}: ${product.title}`
        }
      });

      await chatService.sendMessage(
        conversationId,
        `🎉 *Appointment Confirmed!*\n\n✅ *${product.title}*\n📅 Date: ${startTime.toLocaleDateString('en-IN', { dateStyle: 'medium' })}\n⏰ Time: ${session?.selectedTime}\n\nOur team is looking forward to seeing you! A specialist will call you shortly if any changes are needed. 👋`,
        'TEXT',
        tenantId
      );
    }

    this.clearSession(tenantId, contactId);
    return true;
  }

  /**
   * Go back to the previous step.
   */
  async handleBack(tenantId: string, conversationId: string, contactId: string): Promise<boolean> {
    const session = this.getSession(tenantId, contactId);
    if (!session) return false;

    if (session.step === 'CONFIRM' || session.step === 'PRODUCT') {
      // Go back to category selection if type is known
      if (session.selectedType) {
        return this.handleTypeSelection(tenantId, conversationId, contactId, session.selectedType);
      }
    }

    // Default: restart from greeting
    return this.handleGreeting(tenantId, conversationId, contactId);
  }

  /**
   * Main router for shop interaction button/list selections.
   * Returns true if the interaction was handled by the shop flow.
   */
  async routeInteraction(
    tenantId: string,
    conversationId: string,
    contactId: string,
    buttonId: string
  ): Promise<boolean> {
    console.log(`[ShopFlow] 🛍️ Routing interaction: ${buttonId} for contact ${contactId}`);

    if (buttonId.startsWith('shop_type_')) {
      const type = buttonId.replace('shop_type_', '');
      return this.handleTypeSelection(tenantId, conversationId, contactId, type);
    }

    if (buttonId.startsWith('shop_cat_')) {
      const catId = buttonId.replace('shop_cat_', '');
      return this.handleCategorySelection(tenantId, conversationId, contactId, catId);
    }

    if (buttonId.startsWith('shop_date_')) {
        const date = buttonId.replace('shop_date_', '');
        return this.handleTimeSelection(tenantId, conversationId, contactId, date);
    }

    if (buttonId.startsWith('shop_time_')) {
        const time = buttonId.replace('shop_time_', '');
        return this.handleAppointmentReview(tenantId, conversationId, contactId, time);
    }

    if (buttonId.startsWith('shop_prod_')) {
      const productId = buttonId.replace('shop_prod_', '');
      return this.handleProductSelection(tenantId, conversationId, contactId, productId);
    }

    if (buttonId.startsWith('shop_confirm_')) {
      const productId = buttonId.replace('shop_confirm_', '');
      return this.handleConfirmation(tenantId, conversationId, contactId, productId);
    }

    if (buttonId === 'shop_back') {
      return this.handleBack(tenantId, conversationId, contactId);
    }

    if (buttonId === 'shop_cancel') {
      this.clearSession(tenantId, contactId);
      await chatService.sendMessage(
        conversationId,
        '👍 No problem! Feel free to type *Hi* anytime to browse again.',
        'TEXT',
        tenantId
      );
      return true;
    }

    return false;
  }
}

export const shopFlowService = new ShopFlowService();
