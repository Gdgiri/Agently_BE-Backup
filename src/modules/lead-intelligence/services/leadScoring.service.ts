import prisma from '../../../config/database';
import { eventBus, SystemEvents } from '../../../events/eventBus';
import { getProviderForTenant } from '../../../ai/provider';
import { googleMapsService } from './googleMaps.service';
import * as fs from 'fs';
import * as path from 'path';

export class LeadScoringService {
    async scoreLead(tenantId: string, enrichedLeadId: string) {
        const lead = await prisma.enrichedLead.findUnique({ 
            where: { id: enrichedLeadId },
            include: { mapLead: true }
        });
        if (!lead) throw new Error('Enriched lead not found');

        // Fetch scraped data
        const scraped = await prisma.scrapedData.findFirst({
            where: { tenantId, url: lead.website || undefined },
            orderBy: { createdAt: 'desc' }
        });

        // Pro-Tier Logic: Fetch Competitors and GMB Context
        let competitors: any[] = [];
        let reviews: any[] = [];
        if (lead.mapLead?.lat && lead.mapLead?.lng) {
            const placeTypes = (lead.mapLead.rawJson as any)?.types || ['restaurant', 'store'];
            competitors = await googleMapsService.getNearbyCompetitors(lead.mapLead.lat, lead.mapLead.lng, placeTypes[0]);
            reviews = (lead.mapLead.rawJson as any)?.reviews || [];
        }

        const provider = await getProviderForTenant(tenantId);
        
        let imageData = undefined;
        if (scraped?.screenshotUrl) {
            const fullPath = path.join(process.cwd(), 'public', scraped.screenshotUrl);
            if (fs.existsSync(fullPath)) {
                imageData = {
                    data: fs.readFileSync(fullPath).toString('base64'),
                    mimeType: 'image/png'
                };
            }
        }
        
        const scoringPrompt = `You are a Senior Strategic Sales Analyst. 
Analyze this business lead to create a high-conversion sales battlecard.

Lead Details:
- Name: ${lead.name}
- Tech Stack: ${JSON.stringify(scraped?.techStack || [])}
- Scraped Text: ${scraped?.textContent?.substring(0, 500) || 'N/A'}
- Map Rating: ${lead.mapLead?.rating} (${lead.mapLead?.userRatingsTotal} reviews)
- Sample Reviews: ${JSON.stringify(reviews.slice(0, 2).map((r: any) => r.text))}
- Local Competitors: ${JSON.stringify(competitors.map((c: any) => ({ name: c.name, rating: c.rating })))}

Objectives:
1. "Tech Readiness": Score based on benefit from WhatsApp/CRM.
2. "GMB Audit": Identify weaknesses (low reviews, poor engagement, missing images).
3. "The First Hook": Generate a punchy, personalized WhatsApp greeting ($NAME, I saw your site...).
4. "Battlecard": A reason why they are losing to competitors.

Rules:
- Give a score 0-100.
- Return ONLY JSON: 
{ 
  "score": number, 
  "reasons": ["reason1", "..."], 
  "suggestedFirstHook": "string",
  "gmbAudit": { "weaknesses": [], "strengths": [], "battlecard": "string" } 
}`;

        let result;
        try {
            const aiResponse = await provider.generateCompletion(scoringPrompt, { 
                temperature: 0.3,
                image: imageData
            });
            const cleanedResponse = aiResponse.content.match(/\{[\s\S]*\}/)?.[0] || '{"score": 50, "reasons": ["ai_parse_failed"]}';
            result = JSON.parse(cleanedResponse);
        } catch (error) {
            console.warn('[LeadScoring] AI scoring failed:', (error as Error).message);
            result = this.fallbackScoring(lead);
        }

        const leadScore = await prisma.leadScore.create({
            data: {
                tenantId,
                leadId: enrichedLeadId,
                score: result.score || 50,
                reasons: result.reasons || [],
                suggestedFirstHook: result.suggestedFirstHook,
                gmbAudit: result.gmbAudit
            }
        });

        eventBus.emitSystemEvent(SystemEvents.LEAD_SCORED, tenantId, leadScore);
        return leadScore;
    }

    private fallbackScoring(lead: any) {
        let score = 30;
        const reasons = ["heuristic_fallback"];
        if (lead.hasEmail) score += 20;
        if (lead.hasSocial) score += 20;
        if (lead.website) score += 10;
        return { score, reasons };
    }
}

export const leadScoringService = new LeadScoringService();
