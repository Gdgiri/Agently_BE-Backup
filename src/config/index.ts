
export const metaConfig = {
    apiVersion: process.env.META_API_VERSION || 'v19.0',
    baseUrl: `https://graph.facebook.com/${process.env.META_API_VERSION || 'v19.0'}`,
    verifyToken: process.env.META_VERIFY_TOKEN || '',
};

export const aiConfig = {
    provider: process.env.AI_PROVIDER || 'openai',
    apiKey: process.env.AI_API_KEY || '',
    model: process.env.AI_MODEL || 'gpt-4',
    maxTokens: parseInt(process.env.AI_MAX_TOKENS || '2000', 10),
    rateLimitPerMinute: parseInt(process.env.AI_RATE_LIMIT || '10', 10),
};

export const jwtConfig = {
    secret: process.env.JWT_SECRET || 'change-me-in-production',
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '30d',
};
