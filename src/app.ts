
import express, { Express, Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import dotenv from 'dotenv';
import { globalErrorHandler } from './middlewares/errorHandler';
import routes from './routes';
import publicRoutes from './routes/public';

dotenv.config();

const app: Express = express();

// Middlewares
app.use(helmet());
app.use(cors({
    origin: process.env.NODE_ENV === 'production'
        ? [process.env.FRONTEND_URL].filter(Boolean) as string[]
        : ['http://localhost:8000', 'http://localhost:5173', 'http://localhost:3000', 'http://localhost:3001', 'http://127.0.0.1:8000', 'http://127.0.0.1:5173', 'http://127.0.0.1:3000', 'http://127.0.0.0:3001'],
    credentials: true,
}));

app.use(express.json());
app.use(morgan('dev'));
app.use('/uploads', express.static('uploads'));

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
