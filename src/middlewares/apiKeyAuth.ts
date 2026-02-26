
import { Request, Response, NextFunction } from 'express';
import { apiKeyRepository } from '../repositories/apiKeyRepository';

export interface ApiKeyRequest extends Request {
    tenant?: {
        id: string;
        wabaId: string | null;
        phoneNumberId: string | null;
        accessToken: string | null;
    };
    apiKeyId?: string;
}

export const authenticateApiKey = async (req: ApiKeyRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;

    if (!authHeader) {
        return res.status(401).json({
            success: false,
            error: "Authentication required. Use 'Authorization: Bearer <API_KEY>'",
            source: "validation"
        });
    }

    // Handle cases where Postman/Clients might send multiple tokens (comma separated)
    const tokens = authHeader.split(',').map(t => t.trim());
    let key = '';

    // Specifically look for our wa_live key if multiple exist
    const staticKey = tokens.find(t => t.includes('wa_live_'));
    if (staticKey) {
        key = staticKey.split(' ')[1] || '';
    } else {
        key = tokens[0].split(' ')[1] || '';
    }

    // Help users who accidentally use a Dashboard JWT instead of an API Key
    if (key.startsWith('ey')) {
        return res.status(401).json({
            success: false,
            error: `Token mismatch: You sent a session JWT (starting with 'ey...'). Please use your static API key (starting with 'wa_live_').`,
            received_prefix: key.substring(0, 8),
            source: "validation"
        });
    }

    console.log(`[ApiKeyAuth] Received key: ${key.substring(0, 12)}...`);

    try {
        const apiKey = (await apiKeyRepository.findByKey(key)) as any;

        if (!apiKey || apiKey.status !== 'ACTIVE') {
            return res.status(401).json({
                success: false,
                error: "Invalid or inactive API key",
                received_key_prefix: key.substring(0, 12),
                source: "validation"
            });
        }

        // Attach tenant info to request
        req.tenant = {
            id: apiKey.tenant.id,
            wabaId: apiKey.tenant.wabaId,
            phoneNumberId: apiKey.tenant.phoneNumberId,
            accessToken: apiKey.tenant.accessToken
        };
        req.apiKeyId = apiKey.id;

        // Update last used timestamp asynchronously
        apiKeyRepository.updateLastUsed(apiKey.id).catch(console.error);

        next();
    } catch (error: any) {
        console.error('[ApiKeyAuth] Error:', error.message);
        res.status(500).json({
            success: false,
            error: "Internal server error during authentication",
            source: "server"
        });
    }
};
