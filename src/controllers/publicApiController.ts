
import { Response, NextFunction } from 'express';
import { ApiKeyRequest } from '../middlewares/apiKeyAuth';
import { templateRepository } from '../repositories/templateRepository';
import { MetaService } from '../integrations/MetaService';
import prisma from '../config/database';

export class PublicApiController {
    async ingestCustomer(req: ApiKeyRequest, res: Response, next: NextFunction) {
        try {
            const { name, phone, storeName } = req.body;
            const tenantId = req.tenant!.id;

            // 1. Validation
            if (!phone) {
                return res.status(400).json({
                    success: false,
                    error: "Missing required field: 'phone' is required",
                    source: "validation"
                });
            }

            // Phone normalization: keep only digits and +
            const normalizedPhone = phone.replace(/[^\d+]/g, '');
            if (normalizedPhone.length < 10) {
                return res.status(400).json({
                    success: false,
                    error: "Invalid phone number format",
                    source: "validation"
                });
            }

            // 2. Upsert Contact
            const existing = await prisma.contact.findUnique({
                where: { phoneNumber_tenantId: { phoneNumber: normalizedPhone, tenantId } }
            });

            const contact = await prisma.contact.upsert({
                where: { phoneNumber_tenantId: { phoneNumber: normalizedPhone, tenantId } },
                create: {
                    phoneNumber: normalizedPhone,
                    tenantId,
                    name: name || undefined
                },
                update: {
                    name: name || undefined
                },
            });

            // 3. Handle storeName as tag
            let tagName: string | null = null;
            if (storeName) {
                const normalizedStore = storeName.toLowerCase().trim();
                tagName = `store:${normalizedStore}`;

                // Find or create tag
                const tag = await prisma.tag.upsert({
                    where: { name_tenantId: { name: tagName, tenantId } },
                    create: { name: tagName, tenantId },
                    update: {} // No update needed if exists
                });

                // Attach tag to contact
                await prisma.contactTag.upsert({
                    where: { contactId_tagId: { contactId: contact.id, tagId: tag.id } },
                    create: { contactId: contact.id, tagId: tag.id },
                    update: {}
                });
            }

            console.log(`[PublicAPI][Ingest] Tenant ${tenantId} ingested ${normalizedPhone} (Tag: ${tagName})`);

            return res.json({
                success: true,
                contactId: contact.id,
                created: !existing,
                tag: tagName
            });

        } catch (error) {
            next(error);
        }
    }

    async sendTemplate(req: ApiKeyRequest, res: Response, next: NextFunction) {
        try {
            const { to, template: templateName, variables } = req.body;

            // 1. Validation
            if (!to || !templateName) {
                return res.status(400).json({
                    success: false,
                    error: "Missing required fields: 'to' and 'template' are required",
                    source: "validation"
                });
            }

            if (!req.tenant?.accessToken || (!req.tenant?.phoneNumberId && !req.tenant?.wabaId)) {
                console.log(`[PublicAPI][ConfigError] Missing Meta credentials for tenant:`, req.tenant);
                return res.status(422).json({
                    success: false,
                    error: "Client Meta credentials not configured. Missing Phone Number ID or Access Token.",
                    source: "validation"
                });
            }

            // Phone normalization for 'to' field
            const normalizedTo = to.replace(/[^\d+]/g, '');

            console.log(`[PublicAPI][Debug] Using Config - PhoneID: ${req.tenant.phoneNumberId || req.tenant.wabaId}`);

            // 2. Find template
            const allTemplates = await templateRepository.findAll(req.tenant.id);
            const template = allTemplates.find(t => t.name === templateName);

            if (!template) {
                console.log(`[PublicAPI][Error] Template '${templateName}' not found for tenant ${req.tenant.id}`);
                return res.status(404).json({
                    success: false,
                    error: `Template '${templateName}' not found or not approved`,
                    source: "validation"
                });
            }

            console.log(`[PublicAPI][Debug] Found template: ${template.name}, Status: ${template.status}, Lang: ${template.language}`);

            if (template.status !== 'APPROVED') {
                return res.status(422).json({
                    success: false,
                    error: `Template '${templateName}' is in ${template.status} status. Only APPROVED templates can be sent.`,
                    source: "validation"
                });
            }

            // 3. Build Meta Payload
            const metaService = new MetaService(
                req.tenant.accessToken!,
                req.tenant.phoneNumberId || req.tenant.wabaId || ''
            );

            // Advanced Variable Mapping:
            // Meta expects components. If we just have an array of variables, 
            // we'll try to be smart. For now, we put all variables in the BODY.
            // If the template has a HEADER variable, this might need manual mapping.
            const components: any[] = [];

            if (variables && Array.isArray(variables) && variables.length > 0) {
                // We'll put all variables into the body component as standard.
                // Note: If users need to fill Header variables, we could add a "header_variables" field to the API later.
                components.push({
                    type: "body",
                    parameters: variables.map(v => ({
                        type: "text",
                        text: String(v)
                    }))
                });
            }

            // 4. Send via Meta API
            console.log(`[PublicAPI][Send] Sending '${templateName}' to ${normalizedTo}`);
            console.log(`[PublicAPI][Payload] Components: ${JSON.stringify(components)}`);

            try {
                const result = await metaService.sendTemplate(
                    normalizedTo,
                    template.name,
                    template.language,
                    components
                );

                console.log(`[PublicAPI][Success] Meta Response: ${JSON.stringify(result)}`);

                return res.json({
                    success: true,
                    messageId: result.messages?.[0]?.id || "unknown",
                    status: "sent"
                });

            } catch (error: any) {
                const metaError = error.response?.data?.error;
                console.error('[PublicAPI][MetaError]', JSON.stringify(metaError || error.message));

                return res.status(422).json({
                    success: false,
                    error: metaError?.message || error.message || "Meta API error",
                    source: "meta",
                    metaCode: metaError?.code
                });
            }

        } catch (error) {
            next(error);
        }
    }
}

export const publicApiController = new PublicApiController();
