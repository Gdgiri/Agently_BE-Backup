
import axios from 'axios';
import FormData from 'form-data';
import { normalizeImage } from '../utils/imageNormalization';

export class MetaService {
    private readonly baseUrl = 'https://graph.facebook.com/v19.0';
    private accessToken: string;
    private phoneNumberId: string;

    constructor(accessToken: string, phoneNumberId: string) {
        this.accessToken = accessToken;
        this.phoneNumberId = phoneNumberId;
    }

    /**
     * 🛡️ UNIVERSAL IMAGE COMPATIBILITY GUARD
     * Converts modern formats (WebP, AVIF) to standard JPG via weserv.nl proxy.
     * This prevents the "Media upload error (131053)" crashing the bot.
     */
    /**
     * 🛡️ GLOBAL MEDIA RESOLVER (Zero Bypass Guard)
     * Checks if a media URL is compatible with WhatsApp.
     * If incompatible (e.g., WebP), it automatically normalizes and uploads to Meta.
     */
    private async resolveSafeMedia(url: string | undefined): Promise<{ link?: string; id?: string } | undefined> {
        if (!url) return undefined;
        if (url.startsWith('id:')) return { id: url.replace('id:', '') };
        
        const lowerUrl = url.toLowerCase();
        // ⚔️ Hyper-Strict Check: Only trust explicit .jpg, .jpeg, or .png
        // Everything else is treated as potentially dangerous WebP/AVIF
        const isVerifiedSafe = lowerUrl.endsWith('.jpg') || lowerUrl.endsWith('.jpeg') || lowerUrl.endsWith('.png');

        if (!isVerifiedSafe) {
            console.log(`[MetaService][Guard] 🛡️ AUTO-NORMALIZING: ${url}`);
            const normalized = await normalizeImage(url);
            if (normalized) {
                try {
                    const mediaId = await this.uploadMedia(normalized.buffer, normalized.fileName, normalized.mimeType);
                    return { id: mediaId };
                } catch (e: any) {
                    console.error('[MetaService][Guard] ❌ Normalization Upload Failed, skipping image:', e.message);
                    return undefined; // 🛡️ FALLBACK: Return undefined to skip image but let text through
                }
            } else {
                console.warn('[MetaService][Guard] ⚠️ Normalization failed to produce buffer, skipping image.');
                return undefined; // 🛡️ FALLBACK: Only text will be sent
            }
        }
        
        return { link: url };
    }

    private ensureCompatibleUrl(url: string | undefined): string | undefined {
        if (!url) return url;
        const lowerUrl = url.toLowerCase();
        // If it's a modern format OR doesn't have a recognized safe extension, proxy it to be safe.
        // This catches cases where the extension might be missing but the mime type is still WebP.
        if (lowerUrl.includes('.webp') || lowerUrl.includes('.avif') || (!lowerUrl.includes('.jpg') && !lowerUrl.includes('.jpeg') && !lowerUrl.includes('.png'))) {
            return `https://images.weserv.nl/?url=${encodeURIComponent(url)}&output=jpg`;
        }
        return url;
    }

    private getHeaders() {
        return {
            'Authorization': `Bearer ${this.accessToken}`,
            'Content-Type': 'application/json'
        };
    }

    /**
     * Fetch the Facebook Business Manager ID from the WABA ID.
     * Meta requires Business ID (not WABA ID) to create product catalogs.
     */
    async getBusinessId(wabaId: string): Promise<string | null> {
        try {
            console.log(`[MetaService] Fetching business ID for WABA: ${wabaId}`);
            const response = await axios.get(
                `${this.baseUrl}/${wabaId}`,
                {
                    params: { fields: 'id,name,business' },
                    headers: this.getHeaders()
                }
            );
            const businessId = response.data?.business?.id || null;
            console.log(`[MetaService] Business ID resolved: ${businessId}`);
            return businessId;
        } catch (error: any) {
            console.error('[MetaService] Failed to fetch business ID:', error.response?.data || error.message);
            return null;
        }
    }

    async sendMessage(to: string, text: string) {
        try {
            const response = await axios.post(
                `${this.baseUrl}/${this.phoneNumberId}/messages`,
                {
                    messaging_product: 'whatsapp',
                    recipient_type: 'individual',
                    to,
                    type: 'text',
                    text: { body: text }
                },
                { headers: this.getHeaders() }
            );
            return response.data;
        } catch (error: any) {
            console.error('Meta API Error:', error.response?.data || error.message);
            throw error;
        }
    }



    async createTemplate(wabaId: string, templateData: {
        name: string;
        category: 'MARKETING' | 'UTILITY' | 'AUTHENTICATION';
        language: string;
        components: any[];
    }) {
        try {
            console.log(`[MetaAudit][createTemplate] OUTGOING Request to WABA: ${wabaId}`);


            const payload = {
                name: templateData.name,
                category: templateData.category,
                language: templateData.language,
                components: templateData.components,
            };

            console.log('[MetaAudit][createTemplate] FINAL_OUTGOING_PAYLOAD:', JSON.stringify(payload, null, 2));

            const response = await axios.post(
                `${this.baseUrl}/${wabaId}/message_templates`,
                payload,
                { headers: this.getHeaders() }
            );

            console.log('[MetaAudit][createTemplate] SUCCESS Response:', JSON.stringify(response.data, null, 2));
            return { success: true, ...response.data };
        } catch (error: any) {
            const metaError = error.response?.data?.error;
            console.error('[MetaAudit][createTemplate] Meta API Rejection:', JSON.stringify(metaError || error.message, null, 2));

            return {
                success: false,
                provider: "meta",
                error: metaError?.message || error.message || 'Unknown Meta API error',
                metaCode: metaError?.code,
                type: metaError?.type,
                traceId: metaError?.fbtrace_id,
                error_user_title: metaError?.error_user_title,
                error_user_msg: metaError?.error_user_msg
            };
        }
    }

    async sendTemplate(to: string, templateName: string, languageCode: string, components: any[] = []) {
        try {
            // 🛡️ Resolve all media parameters in components asynchronously
            const resolvedComponents = components ? await Promise.all(components.map(async (comp) => {
                if (comp.parameters) {
                    const resolvedParams = await Promise.all(comp.parameters.map(async (p: any) => {
                        if (p.image?.link) {
                            const resolved = await this.resolveSafeMedia(p.image.link);
                            if (!resolved) console.warn(`[MetaService][Template] Header Image normalization failed for ${p.image.link}, skipping image parameter.`);
                            return { ...p, image: resolved || undefined };
                        }
                        if (p.video?.link) {
                            const resolved = await this.resolveSafeMedia(p.video.link);
                            return { ...p, video: resolved || undefined };
                        }
                        if (p.document?.link) {
                            const resolved = await this.resolveSafeMedia(p.document.link);
                            return { ...p, document: resolved || undefined };
                        }
                        return p;
                    }));
                    return { ...comp, parameters: resolvedParams };
                }
                return comp;
            })) : [];

            const payload = {
                messaging_product: 'whatsapp',
                to,
                type: 'template',
                template: {
                    name: templateName,
                    language: { code: languageCode },
                    components: resolvedComponents
                }
            };
            console.log(`[MetaService] 📤 Sending Hardened Template: ${templateName} to ${to}`);
            const response = await axios.post(
                `${this.baseUrl}/${this.phoneNumberId}/messages`,
                payload,
                { headers: this.getHeaders() }
            );
            return response.data;
        } catch (error: any) {
            console.error('Meta API Error (sendTemplate):', error.response?.data || error.message);
            throw error;
        }
    }

    async sendFlow(to: string, flowData: {
        flowId: string;
        flowCta: string;
        screen?: string;
        data?: any;
        header?: string;
        body: string;
        footer?: string;
        flowToken?: string;
        mode?: 'draft' | 'published';
    }) {
        try {
            const payload: any = {
                messaging_product: 'whatsapp',
                recipient_type: 'individual',
                to,
                type: 'interactive',
                interactive: {
                    type: 'flow',
                    header: flowData.header ? { type: 'text', text: flowData.header } : undefined,
                    body: { text: flowData.body },
                    footer: flowData.footer ? { text: flowData.footer } : undefined,
                    action: {
                        name: 'flow',
                        parameters: {
                            flow_message_version: '3',
                            flow_token: flowData.flowToken || 'unused',
                            flow_id: flowData.flowId,
                            flow_cta: flowData.flowCta,
                            flow_action: flowData.screen ? 'navigate' : 'data_exchange',
                            mode: flowData.mode || 'published',
                            flow_action_payload: flowData.screen ? {
                                screen: flowData.screen,
                                data: flowData.data || {}
                            } : undefined
                        }
                    }
                }
            };

            const response = await axios.post(
                `${this.baseUrl}/${this.phoneNumberId}/messages`,
                payload,
                { headers: this.getHeaders() }
            );
            return response.data;
        } catch (error: any) {
            console.error('Meta API Error (sendFlow):', error.response?.data || error.message);
            throw error;
        }
    }

    async sendInteractiveButtons(to: string, data: { body: string; buttons: { id: string; title: string }[]; header?: string; footer?: string; mediaUrl?: string; headerType?: string }) {
        try {
            let header: any = undefined;
            if (data.mediaUrl && data.headerType && ['IMAGE', 'VIDEO', 'DOCUMENT'].includes(data.headerType)) {
                const resolved = await this.resolveSafeMedia(data.mediaUrl);
                header = {
                    type: data.headerType.toLowerCase(),
                    [data.headerType.toLowerCase()]: resolved
                };
            } else if (data.header) {
                header = { type: 'text', text: data.header };
            }

            const payload = {
                messaging_product: 'whatsapp',
                recipient_type: 'individual',
                to,
                type: 'interactive',
                interactive: {
                    type: 'button',
                    header,
                    body: { text: data.body || 'Please select an option:' },
                    footer: data.footer ? { text: data.footer } : undefined,
                    action: {
                        buttons: (() => {
                            const seen = new Set();
                            return data.buttons.slice(0, 3).map(b => {
                                let uniqueTitle = (b.title || 'Option').trim();
                                // Meta limitation: Button titles must be unique
                                while (seen.has(uniqueTitle.toLowerCase())) {
                                    uniqueTitle += ' ';
                                }
                                seen.add(uniqueTitle.toLowerCase());
                                return {
                                    type: 'reply',
                                    reply: { id: b.id, title: uniqueTitle }
                                };
                            });
                        })()
                    }
                }
            };
            const response = await axios.post(`${this.baseUrl}/${this.phoneNumberId}/messages`, payload, { headers: this.getHeaders() });
            return response.data;
        } catch (error: any) {
            console.error('Meta API Error (Interactive Buttons):', error.response?.data || error.message);
            throw error;
        }
    }

    async sendInteractiveList(to: string, data: { body: string; buttonName: string; sections: { title?: string; rows: { id: string; title: string; description?: string }[] }[]; header?: string; footer?: string; mediaUrl?: string; headerType?: string }) {
        try {
            let header: any = undefined;
            if (data.mediaUrl && data.headerType && ['IMAGE', 'VIDEO', 'DOCUMENT'].includes(data.headerType)) {
                const resolved = await this.resolveSafeMedia(data.mediaUrl);
                header = {
                    type: data.headerType.toLowerCase(),
                    [data.headerType.toLowerCase()]: resolved
                };
            } else if (data.header) {
                header = { type: 'text', text: data.header };
            }

            // --- SAFETY: Meta requires at least one section AND at least one row per section ---
            if (!data.sections || !Array.isArray(data.sections) || data.sections.length === 0) {
                console.error('[MetaService][Error] Interactive List requires at least one section.', data);
                throw new Error('Interactive List requires at least one section.');
            }

            const validSections = data.sections.map(section => ({
                ...section,
                rows: (section.rows || []).filter((row: any) => !!row.title && !!row.id).slice(0, 10)
            })).filter(section => section.rows.length > 0);

            if (validSections.length === 0) {
                console.error('[MetaService][Error] Interactive List requires at least one section with at least one row.', data);
                throw new Error('Interactive List requires at least one valid row.');
            }

            const payload = {
                messaging_product: 'whatsapp',
                recipient_type: 'individual',
                to,
                type: 'interactive',
                interactive: {
                    type: 'list',
                    header,
                    body: { text: data.body || 'Please select from the list:' },
                    footer: data.footer ? { text: data.footer } : undefined,
                    action: {
                        button: data.buttonName || 'Select',
                        sections: validSections
                    }
                }
            };
            const response = await axios.post(`${this.baseUrl}/${this.phoneNumberId}/messages`, payload, { headers: this.getHeaders() });
            return response.data;
        } catch (error: any) {
            console.error('Meta API Error (Interactive List):', error.response?.data || error.message);
            throw error;
        }
    }

    async sendInteractiveCTA(to: string, data: { body: string; buttonLabel: string; url: string; header?: string; footer?: string; mediaUrl?: string; headerType?: string }) {
        try {
            let header: any = undefined;
            if (data.mediaUrl && data.headerType && ['IMAGE', 'VIDEO', 'DOCUMENT'].includes(data.headerType)) {
                const resolved = await this.resolveSafeMedia(data.mediaUrl);
                header = {
                    type: data.headerType.toLowerCase(),
                    [data.headerType.toLowerCase()]: resolved
                };
            } else if (data.header) {
                header = { type: 'text', text: data.header };
            }

            const payload = {
                messaging_product: 'whatsapp',
                recipient_type: 'individual',
                to,
                type: 'interactive',
                interactive: {
                    type: 'cta_url',
                    header,
                    body: { text: data.body || 'Click the button below:' },
                    footer: data.footer ? { text: data.footer } : undefined,
                    action: {
                        name: 'cta_url',
                        parameters: {
                            display_text: data.buttonLabel,
                            url: data.url
                        }
                    }
                }
            };
            const response = await axios.post(`${this.baseUrl}/${this.phoneNumberId}/messages`, payload, { headers: this.getHeaders() });
            return response.data;
        } catch (error: any) {
            console.error('Meta API Error (Interactive CTA):', error.response?.data || error.message);
            throw error;
        }
    }

    async sendMedia(to: string, type: 'image' | 'video' | 'document', url: string, caption?: string) {
        try {
            const resolved = await this.resolveSafeMedia(url);
            
            // 🛡️ ZERO BYPASS: If no safe media could be resolved (normalization failed), skip sending media
            if (!resolved) {
                console.warn(`[MetaService][Fallback] Skipped media of type ${type} as no safe format could be resolved for: ${url}`);
                return { success: true, message: 'Media skipped due to incompatibility' }; 
            }

            const payload = {
                messaging_product: 'whatsapp',
                recipient_type: 'individual',
                to,
                type,
                [type]: { ...resolved, caption }
            };
            const response = await axios.post(`${this.baseUrl}/${this.phoneNumberId}/messages`, payload, { headers: this.getHeaders() });
            return response.data;
        } catch (error: any) {
            console.error(`Meta API Error (Media ${type}):`, error.response?.data || error.message);
            throw error;
        }
    }

    async getTemplates(wabaId: string) {
        try {
            const response = await axios.get(
                `${this.baseUrl}/${wabaId}/message_templates`,
                { headers: this.getHeaders() }
            );
            return response.data;
        } catch (error: any) {
            throw error;
        }
    }

    async getCatalogues(businessId: string) {
        try {
            // Get catalogues owned by the business
            const response = await axios.get(
                `${this.baseUrl}/${businessId}/owned_product_catalogs`,
                { headers: this.getHeaders() }
            );
            return response.data;
        } catch (error: any) {
            console.error('Meta API Error (getCatalogues):', error.response?.data || error.message);

            // Fallback: try client_product_catalogs if owned returns empty or fails (though owned is more common for self-setup)
            try {
                const responseFallback = await axios.get(
                    `${this.baseUrl}/${businessId}/client_product_catalogs`,
                    { headers: this.getHeaders() }
                );
                return responseFallback.data;
            } catch (fallbackError) {
                throw error;
            }
        }
    }

    async getProducts(catalogId: string) {
        try {
            const response = await axios.get(
                `${this.baseUrl}/${catalogId}/products?fields=id,name,description,price,currency,usage,image_url,retailer_id,availability`,
                { headers: this.getHeaders() }
            );
            return response.data;
        } catch (error: any) {
            const errorMessage = error.response?.data?.error?.message || error.message;
            console.error('Meta API Error (getProducts):', error.response?.data || error.message);
            throw new Error(`Meta API Error: ${errorMessage}`);
        }
    }

    async deleteTemplate(wabaId: string, templateName: string) {
        try {
            console.log(`[MetaService] Attempting to delete template: ${templateName} from WABA: ${wabaId}`);
            const response = await axios.delete(
                `${this.baseUrl}/${wabaId}/message_templates`,
                {
                    params: { name: templateName },
                    headers: this.getHeaders()
                }
            );
            console.log(`[MetaService] Delete Response:`, JSON.stringify(response.data, null, 2));
            return response.data;
        } catch (error: any) {
            console.error('Meta API Error (deleteTemplate):', error.response?.data || error.message);
            // If template is already deleted or not found, we can consider it a success for our purposes
            if (error.response?.status === 404 || error.response?.data?.error?.code === 100) {
                console.log(`[MetaService] Template ${templateName} not found on Meta, skipping.`);
                return { success: true, skipped: true };
            }
            throw new Error(error.response?.data?.error?.message || 'Failed to delete template from Meta');
        }
    }

    async createProduct(catalogId: string, productData: {
        name: string;
        description?: string;
        image_url: string;
        price: number;
        currency: string;
        availability?: string;
        condition?: string;
        brand?: string;
        retailer_id?: string;
        url?: string;
    }) {
        try {
            console.log(`[MetaService] Creating product in Catalog: ${catalogId}`);
            const response = await axios.post(
                `${this.baseUrl}/${catalogId}/products`,
                productData,
                { headers: this.getHeaders() }
            );
            return response.data;
        } catch (error: any) {
            console.error('Meta API Error (createProduct):', error.response?.data || error.message);
            throw new Error(error.response?.data?.error?.message || 'Failed to create product on Meta');
        }
    }

    async createCatalog(businessId: string, name: string) {
        try {
            console.log(`[MetaService] Creating catalog: ${name} for Business ID: ${businessId}`);
            const response = await axios.post(
                `${this.baseUrl}/${businessId}/product_catalogs`,
                { name },
                { headers: this.getHeaders() }
            );
            return response.data;
        } catch (error: any) {
            console.error('Meta API Error (createCatalog):', error.response?.data || error.message);
            throw new Error(error.response?.data?.error?.message || 'Failed to create catalog on Meta');
        }
    }

    async deleteProduct(catalogId: string, retailerId: string) {
        try {
            console.log(`[MetaService] Deleting product ${retailerId} from Catalog: ${catalogId}`);
            // Note: For catalog items, we often use retailer_id to delete or specific item ID
            // Using retailer_id as requested by user in Step 7
            const response = await axios.delete(
                `${this.baseUrl}/${catalogId}/products`,
                {
                    params: { retailer_id: retailerId },
                    headers: this.getHeaders()
                }
            );
            return response.data;
        } catch (error: any) {
            console.error('Meta API Error (deleteProduct):', error.response?.data || error.message);
            // Non-critical if not found
            if (error.response?.status === 404) return { success: true, message: 'Already deleted' };
            throw new Error(error.response?.data?.error?.message || 'Failed to delete product from Meta');
        }
    }

    /**
     * 📤 UPLOAD MEDIA TO META
     * Required for locally-converted or uploaded images.
     * Returns the media_id.
     */
    async uploadMedia(fileBuffer: Buffer, fileName: string, mimeType: string): Promise<string> {
        try {
            console.log(`[MetaService] 📤 Uploading media: ${fileName} (${mimeType})...`);
            
            const form = new FormData();
            form.append('messaging_product', 'whatsapp');
            form.append('file', fileBuffer, { filename: fileName, contentType: mimeType });
            form.append('type', 'image'); // Default to image for now

            const response = await axios.post(
                `${this.baseUrl}/${this.phoneNumberId}/media`,
                form,
                {
                    headers: {
                        ...this.getHeaders(),
                        ...form.getHeaders()
                    }
                }
            );

            const mediaId = response.data.id;
            console.log(`[MetaService] ✅ Media uploaded! ID: ${mediaId}`);
            return mediaId;
        } catch (error: any) {
            console.error('[MetaService] ❌ Media upload failed:', error.response?.data || error.message);
            throw error;
        }
    }
}
