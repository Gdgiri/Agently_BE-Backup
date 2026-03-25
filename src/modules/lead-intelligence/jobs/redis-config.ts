import { ConnectionOptions } from 'bullmq';

// Configuration for Redis connection
// Support for REDIS_URL (common in cloud providers like Railway/Heroku)
const connectionOptions: ConnectionOptions = process.env.REDIS_URL 
    ? { url: process.env.REDIS_URL } 
    : {
        host: process.env.REDIS_HOST || '127.0.0.1',
        port: parseInt(process.env.REDIS_PORT || '6379'),
        password: process.env.REDIS_PASSWORD,
    };

export const redisConnection: ConnectionOptions = {
    ...connectionOptions,
    maxRetriesPerRequest: null,
};
