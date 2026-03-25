import prisma from '../../../config/database';
import { eventBus, SystemEvents } from '../../../events/eventBus';
import { scraperService } from './scraper.service';

export class LeadEnrichmentService {
    async enrichLead(tenantId: string, mapLeadId: string) {
        const mapLead = await prisma.mapLead.findUnique({ where: { id: mapLeadId } });
        if (!mapLead) throw new Error('Map lead not found');

        let emails: string[] = [];
        let phones: string[] = mapLead.phone ? [mapLead.phone] : [];
        let socialLinks: any = {};

        if (mapLead.website) {
            const scraped = await scraperService.scrapeWebsite(tenantId, mapLead.website);
            emails = (scraped.emails as string[]) || [];
            const scrapedPhones = (scraped.phones as string[]) || [];
            phones = Array.from(new Set([...phones, ...scrapedPhones]));
            socialLinks = scraped.socialLinks || {};
        }

        const lead = await prisma.enrichedLead.create({
            data: {
                tenantId,
                mapLeadId,
                name: mapLead.name,
                email: emails?.[0] || null,
                phone: phones?.[0] || null,
                website: mapLead.website,
                socialLinks: socialLinks,
                hasEmail: !!emails?.length,
                hasPhone: !!phones?.length,
                hasSocial: !!Object.keys(socialLinks || {}).length,
                status: 'ENRICHED'
            }
        });

        eventBus.emitSystemEvent(SystemEvents.LEAD_ENRICHED, tenantId, lead);
        return lead;
    }
}

export const leadEnrichmentService = new LeadEnrichmentService();
