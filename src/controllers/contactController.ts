
import { Response, NextFunction } from 'express';
import { TenantRequest } from '../middlewares/tenantResolver';
import { contactService, tagService } from '../services/contactService';

export class ContactController {
    async getAll(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const contacts = await contactService.getAll(req.tenant!.id);
            res.json({ success: true, data: contacts });
        } catch (error) { next(error); }
    }

    async getById(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const contact = await contactService.getById(req.params.id, req.tenant!.id);
            if (!contact) return res.status(404).json({ error: 'Contact not found' });
            res.json({ success: true, data: contact });
        } catch (error) { next(error); }
    }

    async create(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const contact = await contactService.create({ ...req.body, tenantId: req.tenant!.id });
            res.status(201).json({ success: true, data: contact });
        } catch (error) { next(error); }
    }

    async update(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const contact = await contactService.update(req.params.id, req.tenant!.id, req.body);
            res.json({ success: true, data: contact });
        } catch (error) { next(error); }
    }

    async addTag(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const result = await contactService.addTag(req.params.id, req.body.tagId, req.tenant!.id);
            res.json({ success: true, data: result });
        } catch (error) { next(error); }
    }

    async removeTag(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            await contactService.removeTag(req.params.id, req.params.tagId);
            res.json({ success: true });
        } catch (error) { next(error); }
    }

    async importCsv(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            if (!req.file) {
                return res.status(400).json({ error: 'No file uploaded' });
            }

            const { parse } = require('csv-parse/sync');
            const fileContent = req.file.buffer.toString();

            const records: any[] = parse(fileContent, {
                columns: true,
                skip_empty_lines: true,
                trim: true
            });

            // Expected columns: Name, PhoneNumber, Tags (comma separated)
            const contacts = records.map(record => ({
                phoneNumber: record.PhoneNumber || record.phone || record.Phone,
                name: record.Name || record.name,
                tags: record.Tags ? record.Tags.split(',').map((t: string) => t.trim()) : []
            })).filter(c => c.phoneNumber);

            const result = await contactService.importContacts(contacts, req.tenant!.id);
            res.json({ success: true, count: result.length });
        } catch (error) {
            console.error('Import Error:', error);
            next(error);
        }
    }
}

export class TagController {
    async getAll(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const tags = await tagService.getAll(req.tenant!.id);
            res.json({ success: true, data: tags });
        } catch (error) { next(error); }
    }

    async create(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const tag = await tagService.create({ ...req.body, tenantId: req.tenant!.id });
            res.status(201).json({ success: true, data: tag });
        } catch (error) { next(error); }
    }

    async delete(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            await tagService.delete(req.params.id, req.tenant!.id);
            res.json({ success: true });
        } catch (error) { next(error); }
    }
}

export const contactController = new ContactController();
export const tagController = new TagController();
