
import express, { Express, Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import dotenv from 'dotenv';
import { globalErrorHandler } from './middlewares/errorHandler';
import routes from './routes';
import publicRoutes from './routes/public';

const app: Express = express();

// GLOBAL REQUEST LOGGER - Shows EVERYTHING hitting this server
app.use((req, res, next) => {
    console.log(`[GLOBAL] 🌍 ${req.method} ${req.originalUrl} - from ${req.ip}`);
    next();
});

// Middlewares
app.use(helmet());
const allowedOrigins = [
    'https://agently-fe.vercel.app',
    'https://agently-fe-six.vercel.app',
    'http://localhost:8000',
    'http://localhost:5173',
    'http://localhost:3000',
    'http://localhost:3001',
    'http://127.0.0.1:8000',
    'http://127.0.0.1:5173',
    'http://127.0.0.1:3000',
    'http://127.0.0.1:3001',
    'https://agentlyfe1.netlify.app'
];

if (process.env.FRONTEND_URL) {
    allowedOrigins.push(process.env.FRONTEND_URL);
}

app.use(cors({
    origin: (origin, callback) => {
        // Allow requests with no origin (like mobile apps or curl requests)
        if (!origin) return callback(null, true);

        if (allowedOrigins.indexOf(origin) !== -1 || allowedOrigins.some(ao => origin.startsWith(ao))) {
            callback(null, true);
        } else {
            console.log(`[CORS] Rejected Origin: ${origin}`);
            callback(new Error('Not allowed by CORS'));
        }
    },
    credentials: true,
}));

app.use('/api/v1/payment/stripe/webhook', express.raw({ type: 'application/json' }));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));
app.use(morgan('dev'));
app.use('/uploads', express.static('uploads'));
app.use('/screenshots', express.static('public/screenshots'));

// Health Check
app.get('/health', (req: Request, res: Response) => {
    res.status(200).json({ status: 'UP', timestamp: new Date().toISOString() });
});

// API Routes
app.use('/api/v1', routes);
app.use('/api/public', publicRoutes); // Direct mount for user requirement

// Global Error Handler
app.use(globalErrorHandler);

export default app;
