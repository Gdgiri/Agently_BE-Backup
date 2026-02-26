
import { templateRepository } from '../repositories/templateRepository';
import { MetaService } from '../integrations/MetaService';
import prisma from '../config/database';

export class TemplateService {
    async getAll(tenantId: string) {
        const templates = await templateRepository.findAll(tenantId);
        console.log(`[TemplateService] Fetching ${templates.length} templates for tenant: ${tenantId}`);
        return templates.map(t => {
            const content = t.content as any;

            // Handle both object-based (normalized) and array-based (Meta raw) content
            let bodyText = '';
            if (Array.isArray(content)) {
                bodyText = content.find(c => c.type === 'BODY')?.text || '';
            } else {
                bodyText = content?.body?.text || '';
            }

            const matches = bodyText.match(/\{\{(\d+)\}\}/g) || [];
            const variables = [...new Set(matches.map((m: string) => m.match(/\d+/)![0]))].sort((a, b) => Number(a) - Number(b));

            if (variables.length > 0) {
                console.log(`[TemplateService] Detected ${variables.length} variables for: ${t.name}`);
            }

            return {
                id: t.id,
                name: t.name,
                category: t.category,
                language: t.language,
                components: t.content, // Map content to components for frontend
                status: t.status,
                metaTemplateId: t.metaTemplateId,
                lastUpdated: t.lastSyncedAt,
                usageCount: 0, // Placeholder if not tracked
                variables
            };
        });
    }

    async getById(id: string, tenantId: string) {
        return templateRepository.findById(id, tenantId);
    }

    async create(data: { name: string; category: string; language: string; content: any; tenantId: string }) {
        // --- STEP 2 & 5: BACKEND SAFETY NET ---
        console.log(`[TemplateShapeFix] Before normalization: ${Array.isArray(data.content) ? 'array' : typeof data.content}`);
        data.content = this.normalizeContentShape(data.content);
        console.log(`[TemplateShapeFix] After normalization: ${Array.isArray(data.content) ? 'array' : typeof data.content}`);

        return templateRepository.create(data);
    }

    private normalizeContentShape(content: any): any {
        if (!Array.isArray(content)) return content;

        // Convert Array -> Object structure
        const obj: any = {};

        const body = content.find(c => c.type === 'BODY');
        if (body) obj.body = { text: body.text };

        const header = content.find(c => c.type === 'HEADER');
        if (header) {
            obj.header = {
                type: header.format || 'TEXT',
                text: header.text,
                format: header.format || 'TEXT',
                url: header.example?.header_handle?.[0] || ''
            };
        }

        const footer = content.find(c => c.type === 'FOOTER');
        if (footer) obj.footer = { text: footer.text };

        const buttonComp = content.find(c => c.type === 'BUTTONS');
        if (buttonComp) obj.buttons = buttonComp.buttons;

        return obj;
    }


    async createAndSubmit(data: { name: string; category: string; language: string; content: any; tenantId: string }) {
        const template = await this.create(data);
        console.log(`[TemplateFlow] Local template created: ${template.id}`);

        try {
            console.log(`[TemplateFlow] Auto-submitting to Meta context...`);
            const submissionResult = await this.submitToMeta(template.id, data.tenantId);

            if (!submissionResult.success) {
                return {
                    ...template,
                    status: 'REJECTED',
                    metaSubmission: submissionResult
                };
            }

            return {
                ...template,
                status: 'SUBMITTED',
                metaSubmission: submissionResult
            };

        } catch (error: any) {
            console.error(`[TemplateFlow] Unexpected Internal Error:`, error.message);
            return {
                ...template,
                status: 'ERROR',
                metaSubmission: { success: false, error: 'Internal system error during auto-submission' }
            };
        }
    }



    async submitToMeta(templateId: string, tenantId: string) {
        const template = await templateRepository.findById(templateId, tenantId);
        if (!template) throw new Error('Template not found');

        const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
        if (!tenant?.accessToken || !tenant?.wabaId) {
            console.error(`[MetaSubmit][Error] Missing credentials for Tenant: ${tenantId}`);
            throw new Error('Tenant Meta credentials not configured');
        }

        console.log(`[MetaSubmit] Starting submission for: ${template.name}`);
        console.log(`[MetaSubmit] Target WABA: ${tenant.wabaId}`);
        console.log(`[MetaSubmit] Target Phone ID: ${tenant.phoneNumberId || tenant.wabaId}`);

        // Ensure database content is normalized for this submission run
        template.content = this.normalizeContentShape(template.content);

        const normalizedData = this.normalizeTemplateForMeta(template);
        this.validateMetaTemplate(normalizedData);

        const metaService = new MetaService(tenant.accessToken, tenant.phoneNumberId || tenant.wabaId || '');

        try {
            console.log(`[MetaSubmit] Sending request to Meta API...`);

            // Call Meta Graph API
            const result = await metaService.createTemplate(tenant.wabaId, {
                name: normalizedData.name,
                category: normalizedData.category as any,
                language: normalizedData.language,
                components: normalizedData.components,
            });

            console.log(`[MetaSubmitResult] Meta Response:`, JSON.stringify(result, null, 2));

            if (!result.success) {
                console.error(`[MetaSubmitResult] REJECTION: ${result.error}`);
                await templateRepository.updateStatus(templateId, 'FAILED', undefined, result.error);

                return {
                    success: false,
                    source: "meta",
                    message: "Template submission failed",
                    metaError: result.error || "Unknown Meta error",
                    details: result
                };
            }

            if (!result.id) {
                console.error(`[MetaSubmitResult] ERROR: Success flag true but ID missing`);
                await templateRepository.updateStatus(templateId, 'FAILED', undefined, 'Meta returned success but no identifier.');
                throw new Error('Meta did not return a Template ID.');
            }

            console.log(`[MetaSubmitResult] SUCCESS. Meta Template ID: ${result.id}`);
            await templateRepository.updateStatus(templateId, 'PENDING', result.id);

            return {
                success: true,
                status: 'PENDING',
                metaTemplateId: result.id,
                details: result
            };

        } catch (error: any) {
            console.error('[MetaSubmitResult] Unexpected error:', error.message);
            await templateRepository.updateStatus(templateId, 'FAILED', undefined, error.message);
            return {
                success: false,
                source: "server",
                message: "Internal error during Meta submission",
                error: error.message
            };
        }
    }

    async syncTemplateStatusFromMeta(templateId: string, tenantId: string) {
        const template = await templateRepository.findById(templateId, tenantId);
        if (!template || !(template as any).metaTemplateId) {
            console.warn(`[MetaSync] Skipping sync: Template not found or missing metaTemplateId`);
            return null;
        }

        const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
        if (!tenant?.accessToken || !tenant?.wabaId) return null;

        console.log(`[MetaSync] Syncing status for: ${template.name} (${(template as any).metaTemplateId})`);
        const metaService = new MetaService(tenant.accessToken, tenant.wabaId);

        try {
            const response = await metaService.getTemplates(tenant.wabaId);
            const templates = response.data || [];
            const metaTemplate = templates.find((t: any) => t.name === template.name || t.id === (template as any).metaTemplateId);

            if (metaTemplate) {
                console.log(`[MetaSync] Found template on Meta. Status: ${metaTemplate.status}`);
                await templateRepository.updateStatus(templateId, metaTemplate.status, (template as any).metaTemplateId);
                return metaTemplate;
            } else {
                console.warn(`[MetaSync] Template not found on Meta dashboard.`);
                return null;
            }
        } catch (error) {
            console.error(`[MetaSync] Failed to sync:`, error);
            return null;
        }
    }

    private normalizeTemplateForMeta(template: any) {
        // 1. Name Normalization
        const name = template.name.toLowerCase().trim().replace(/[^a-z0-9_]/g, '_');

        // 2. Category Normalization (Uppercase)
        const category = template.category.toUpperCase();

        // 3. Language Normalization (en-US -> en_US)
        let language = template.language.replace('-', '_');
        if (language === 'en') language = 'en_US'; // Meta default

        // 4. Components Normalization
        let rawComponents = Array.isArray(template.content) ? template.content : this.transformToMetaComponents(template.content);


        const components = rawComponents.map((comp: any) => {
            const c = { ...comp };
            console.log(`[MetaAudit][normalize] Processing component: ${c.type}`);


            // --- HEADER FIXES ---
            if (c.type === 'HEADER') {
                if (c.format === 'TEXT' && c.text) {
                    let text = c.text.trim();
                    if (text.startsWith('{{')) text = ' ' + text;
                    if (text.endsWith('}}')) text = text + ' ';
                    c.text = text;
                } else if (['IMAGE', 'VIDEO', 'DOCUMENT'].includes(c.format)) {
                    if (c.example?.header_handle && Array.isArray(c.example.header_handle)) {
                        c.example = { header_handle: [c.example.header_handle[0]] };
                    }
                }
            }


            // --- BODY NORMALIZATION ---
            if (c.type === 'BODY' && c.text) {
                let varIdx = 1;
                c.text = c.text.replace(/\{\{\d+\}\}/g, () => `{{${varIdx++}}}`);
                c.text = c.text.replace(/<[^>]*>?/gm, '');

                // --- META COMPLIANCE: NO LEADING/TRAILING PARAMS ---
                let text = c.text.trim();
                // If it starts with a variable, add a leading period
                if (text.startsWith('{{')) text = '. ' + text;
                // If it ends with a variable, add a trailing period
                if (text.endsWith('}}')) text = text + '.';

                c.text = text;


                // --- META COMPLIANCE: ADD EXAMPLES FOR VARIABLES ---
                const matches = c.text.match(/\{\{\d+\}\}/g) || [];
                if (matches.length > 0) {
                    c.example = {
                        body_text: [matches.map((_: string, i: number) => `Sample ${i + 1}`)]
                    };
                }

                console.log(`[MetaAudit][normalize] Normalized Body: "${c.text}"`);
                console.log(`[MetaAudit][normalize] Generated Examples:`, JSON.stringify(c.example));
            }

            // --- BUTTONS NORMALIZATION ---
            if (c.type === 'BUTTONS') {
                c.buttons = c.buttons.slice(0, 5).map((btn: any) => {
                    const b = { type: btn.type, text: btn.text.slice(0, 25) }; // Max 25 chars
                    if (btn.type === 'URL') {
                        (b as any).url = btn.url;
                        // URL can have 1 variable at the end
                    } else if (btn.type === 'PHONE_NUMBER') {
                        (b as any).phone_number = btn.phone_number.replace(/\s+/g, '');
                    }
                    return b;
                });
            }

            // Remove internal UI fields
            delete c.id;
            delete c.lastModified;

            console.log(`[MetaAudit][normalize] Final Component:`, JSON.stringify(c));
            return c;
        });

        return {
            name,
            category,
            language,
            components
        };
    }

    private validateMetaTemplate(payload: any) {
        // 1. Variable Order Check
        const body = payload.components.find((c: any) => c.type === 'BODY');
        if (body) {
            const matches = body.text.match(/\{\{(\d+)\}\}/g) || [];
            matches.forEach((m: string, i: number) => {
                const num = parseInt(m.match(/\d+/)![0]);
                if (num !== i + 1) throw new Error(`Non-sequential variable found: ${m}. Variables must start from {{1}} and be sequential.`);
            });
        }

        // 2. Button Limits
        const buttonComp = payload.components.find((c: any) => c.type === 'BUTTONS');
        if (buttonComp) {
            const quickReplies = buttonComp.buttons.filter((b: any) => b.type === 'QUICK_REPLY');
            const urls = buttonComp.buttons.filter((b: any) => b.type === 'URL');
            const phones = buttonComp.buttons.filter((b: any) => b.type === 'PHONE_NUMBER');

            if (quickReplies.length > 3) throw new Error('Meta allows maximum 3 Quick Reply buttons.');
            if (urls.length > 2) throw new Error('Meta allows maximum 2 URL buttons.');
            if (phones.length > 1) throw new Error('Meta allows maximum 1 Phone Number button.');
        }

        // 3. Media Link Check
        const header = payload.components.find((c: any) => c.type === 'HEADER');
        if (header && ['IMAGE', 'VIDEO', 'DOCUMENT'].includes(header.format)) {
            const link = header.example?.header_handle?.[0];
            if (link) {
                if (!link.startsWith('https://')) throw new Error('Media header must use a public HTTPS URL.');
                if (link.includes('localhost')) throw new Error('Media header cannot use a localhost URL.');
            }
        }
    }

    private transformToMetaComponents(content: any): any[] {
        if (Array.isArray(content)) return content;
        if (!content || typeof content !== 'object') return [];

        const components: any[] = [];

        // 1. Header
        if (content.header) {
            if (content.header.type === 'TEXT') {
                components.push({ type: 'HEADER', format: 'TEXT', text: content.header.text });
            } else {
                components.push({
                    type: 'HEADER',
                    format: content.header.type,
                    example: { header_handle: [content.header.url || ''] }
                });
            }
        }

        // 2. Body (Required)
        if (content.body) {
            components.push({ type: 'BODY', text: content.body.text });
        }

        // 3. Footer
        if (content.footer) {
            components.push({ type: 'FOOTER', text: content.footer.text });
        }

        // 4. Buttons
        if (content.buttons && Array.isArray(content.buttons) && content.buttons.length > 0) {
            components.push({
                type: 'BUTTONS',
                buttons: content.buttons.map((btn: any) => {
                    const b: any = { type: btn.type, text: btn.text };
                    if (btn.type === 'URL') b.url = btn.url;
                    if (btn.type === 'PHONE_NUMBER') b.phone_number = btn.phone_number;
                    if (btn.type === 'COPY_CODE') b.text = btn.text || 'Copy Code';
                    return b;
                })
            });
        }

        return components;
    }

    private validateTemplateForMeta(template: any) {
        // Keep simple local validation, submission will use the more robust Meta normalizer
        const nameRegex = /^[a-z0-9_]+$/;
        if (!nameRegex.test(template.name)) {
            throw new Error('Template name must be lowercase and use underscores only.');
        }
    }

    async delete(templateId: string, tenantId: string, force: boolean = false) {
        console.log(`[TemplateDelete] Local delete requested for Template: ${templateId}, Tenant: ${tenantId}`);

        const template = await templateRepository.findById(templateId, tenantId);
        if (!template) throw new Error('Template not found');

        // Safety rules: Only REJECTED, DRAFT, PENDING or force=true can be deleted
        const canDeleteFromMeta = ['REJECTED', 'SUBMITTED', 'APPROVED'].includes(template.status);
        const requiresForce = template.status === 'APPROVED';

        if (requiresForce && !force) {
            throw new Error('Templates with status APPROVED cannot be deleted without force=true');
        }

        let metaDeleted = false;

        // Try to delete from Meta if it was ever submitted or approved
        if (canDeleteFromMeta) {
            const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
            if (tenant?.accessToken && tenant?.wabaId) {
                try {
                    console.log(`[MetaDelete] Attempting Meta template deletion for: ${template.name}`);
                    const metaService = new MetaService(tenant.accessToken, tenant.phoneNumberId || tenant.wabaId);
                    await metaService.deleteTemplate(tenant.wabaId, template.name);
                    metaDeleted = true;
                } catch (error: any) {
                    console.warn(`[MetaDelete] Meta deletion failed but continuing local delete: ${error.message}`);
                }
            }
        }

        // Delete locally
        await templateRepository.delete(templateId, tenantId);
        console.log(`[TemplateDelete] Local delete success for Template: ${templateId}`);

        return {
            success: true,
            message: "Template deleted successfully",
            metaDeleted
        };
    }

    async syncFromMeta(tenantId: string) {
        const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
        if (!tenant?.accessToken || !tenant?.wabaId) {
            throw new Error('Tenant Meta credentials not configured');
        }

        const metaService = new MetaService(tenant.accessToken, tenant.wabaId);
        const { data: templates } = await metaService.getTemplates(tenant.wabaId);

        const synced = [];
        for (const tpl of templates) {
            const result = await templateRepository.upsertFromMeta(tpl.name, tenantId, {
                category: tpl.category,
                language: tpl.language,
                content: tpl.components,
                status: tpl.status,
            });
            synced.push(result);
        }

        return synced;
    }
}

export const templateService = new TemplateService();
