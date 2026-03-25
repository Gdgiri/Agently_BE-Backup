import axios from 'axios';
import prisma from '../../../config/database';
import { eventBus, SystemEvents } from '../../../events/eventBus';

export class GoogleMapsService {
    private apiKey = process.env.GOOGLE_MAPS_API_KEY;

    private async geocodeAddress(address: string): Promise<{ lat: number; lng: number } | null> {
        try {
            const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(address)}&key=${this.apiKey}`;
            const response = await axios.get(url);
            if (response.data.results && response.data.results.length > 0) {
                return response.data.results[0].geometry.location;
            }
            return null;
        } catch (error) {
            console.error('[GoogleMapsService] Geocoding failed:', error);
            return null;
        }
    }

    async searchPlaces(tenantId: string, query: string, location?: string, radius?: number, jobId?: string, options?: { previewOnly?: boolean, filters?: any }) {
        if (!tenantId) throw new Error('tenantId is required for map search');
        if (!this.apiKey) return [];

        // Support multiple keywords (comma separated)
        const queries = query.split(',').map(q => q.trim());
        let allResults: any[] = [];

        // Resolve coordinates once for all queries
        let coords: { lat: number; lng: number } | null = null;
        if (location) {
            coords = await this.geocodeAddress(location);
        }

        for (const singleQuery of queries) {
            let url = `https://maps.googleapis.com/maps/api/place/textsearch/json?query=${encodeURIComponent(singleQuery)}&key=${this.apiKey}`;
            if (coords) {
                url += `&location=${coords.lat},${coords.lng}&radius=${radius || 5000}&locationbias=circle:${radius || 5000}@${coords.lat},${coords.lng}`;
            }

            const response = await axios.get(url);
            if (response.data.results) {
                allResults = [...allResults, ...response.data.results];
            }
        }

        // De-duplicate results by place_id
        const uniqueCandidates = Array.from(new Map(allResults.map(item => [item.place_id, item])).values());
        const detailedResults: any[] = [];

        console.log(`[GoogleMapsService] Fetching details for ${uniqueCandidates.length} candidates...`);
        for (const candidate of uniqueCandidates) {
            try {
                // To get phone numbers and websites, we MUST call the details endpoint
                const details = await this.getPlaceDetails(candidate.place_id);
                if (details) {
                    detailedResults.push({ ...candidate, ...details });
                }
            } catch (err) {
                console.warn(`[GoogleMapsService] Failed to get details for ${candidate.place_id}:`, (err as Error).message);
            }
        }

        // Apply filters on the ENRICHED results
        let filteredResults = detailedResults;
        if (options?.filters) {
            filteredResults = detailedResults.filter(place => {
                const phone = place.formatted_phone_number || place.phone;
                const website = place.website;
                
                if (options.filters.hasPhone && !phone) return false;
                if (options.filters.hasWebsite && !website) return false;
                return true;
            });
        }

        if (options?.previewOnly) {
            console.log(`[GoogleMapsService] Preview Mode: Returning ${filteredResults.length} ephemeral results`);
            return filteredResults; // Just return, don't save
        }

        const savedLeads = [];
        for (const place of filteredResults) {
            const lead = await prisma.mapLead.upsert({
                where: { id: place.place_id || '' },
                update: { jobId },
                create: {
                    id: place.place_id,
                    tenantId,
                    jobId,
                    name: place.name,
                    phone: place.formatted_phone_number,
                    address: place.formatted_address,
                    rating: place.rating,
                    userRatingsTotal: place.user_ratings_total,
                    website: place.website,
                    lat: place.geometry?.location?.lat,
                    lng: place.geometry?.location?.lng,
                    source: 'google_maps',
                    rawJson: place
                }
            });
            
            eventBus.emitSystemEvent(SystemEvents.LEAD_CREATED, tenantId, lead);
            savedLeads.push(lead);
        }

        return savedLeads;
    }

    async getPlaceDetails(placeId: string) {
        if (!this.apiKey) throw new Error('GOOGLE_MAPS_API_KEY not configured');
        const url = `https://maps.googleapis.com/maps/api/place/details/json?place_id=${placeId}&fields=name,formatted_phone_number,website,rating,reviews,geometry,types,user_ratings_total&key=${this.apiKey}`;
        const response = await axios.get(url);
        return response.data.result;
    }

    async getNearbyCompetitors(lat: number, lng: number, type: string) {
        if (!this.apiKey) return [];
        const url = `https://maps.googleapis.com/maps/api/place/nearbysearch/json?location=${lat},${lng}&radius=2000&type=${type}&key=${this.apiKey}`;
        const response = await axios.get(url);
        return (response.data.results || []).slice(0, 3); // Top 3 competitors
    }
}

export const googleMapsService = new GoogleMapsService();
