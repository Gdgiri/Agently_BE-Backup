
import { Server as SocketServer } from 'socket.io';
import { Server as HttpServer } from 'http';
import { eventBus, SystemEvents } from './events/eventBus';

export class SocketService {
    private static instance: SocketService;
    private io: SocketServer | null = null;

    private constructor() { }

    public static getInstance(): SocketService {
        if (!SocketService.instance) {
            SocketService.instance = new SocketService();
        }
        return SocketService.instance;
    }

    public init(server: HttpServer) {
        this.io = new SocketServer(server, {
            cors: {
                origin: (origin, callback) => {
                    const origins = [
                        'https://agently-fe.vercel.app',
                        'https://agently-fe-six.vercel.app',
                        'http://localhost:8000',
                        'http://localhost:5173',
                        'http://localhost:3000',
                        'http://localhost:3001'
                    ];
                    if (process.env.FRONTEND_URL) origins.push(process.env.FRONTEND_URL);

                    if (!origin || origins.indexOf(origin) !== -1) {
                        callback(null, true);
                    } else {
                        callback(new Error('Not allowed by CORS'));
                    }
                },
                methods: ['GET', 'POST'],
                credentials: true
            }
        });

        this.io.on('connection', (socket) => {
            // console.log(`[Socket] 🔌 New connection: ${socket.id} | Total clients: ${this.io?.engine.clientsCount}`);

            socket.on('join', (tenantId: string) => {
                if (tenantId) {
                    // console.log(`[Socket] 👤 Client ${socket.id} joining tenant room: ${tenantId}`);
                    socket.join(tenantId);
                    socket.emit('joined', { room: tenantId });
                } else {
                    console.warn(`[Socket] ⚠️ Client ${socket.id} tried to join without tenantId`);
                }
            });

            socket.on('disconnect', () => {
                // console.log(`[Socket] 🚪 Disconnected: ${socket.id} | Clients remaining: ${this.io?.engine.clientsCount}`);
            });
        });

        this.setupEventListeners();
        return this.io;
    }

    private setupEventListeners() {
        // Bridge EventBus to Socket.io
        eventBus.on(SystemEvents.MESSAGE_RECEIVED, ({ tenantId, payload }) => {
            // console.log(`[Socket] 📢 Bridge: MESSAGE_RECEIVED for tenant ${tenantId}`);
            this.emitToTenant(tenantId, 'message:received', payload);
        });

        eventBus.on(SystemEvents.TEMPLATE_STATUS_CHANGED, ({ tenantId, payload }) => {
            // console.log(`[Socket] 📢 Bridge: TEMPLATE_STATUS_CHANGED for tenant ${tenantId}`);
            this.emitToTenant(tenantId, 'template:status_updated', payload);
        });

        eventBus.on(SystemEvents.CAMPAIGN_UPDATED, ({ tenantId, payload }) => {
            // const roomSize = this.io?.sockets.adapter.rooms.get(tenantId)?.size || 0;
            // console.log(`[Socket] 📢 Bridge: CAMPAIGN_UPDATED for tenant ${tenantId}. Active listeners: ${roomSize}`);
            this.emitToTenant(tenantId, 'campaign:updated', payload);
        });

        eventBus.on(SystemEvents.TYPING_STATUS, ({ tenantId, payload }) => {
            this.emitToTenant(tenantId, 'typing:status', payload);
        });

        // Add more bridges as needed
    }

    public emitToTenant(tenantId: string, event: string, data: any) {
        if (this.io) {
            // const roomSize = this.io.sockets.adapter.rooms.get(tenantId)?.size || 0;
            // console.log(`[Socket] 📡 Emitting "${event}" to room ${tenantId} (${roomSize} active listeners)`);
            this.io.to(tenantId).emit(event, data);
        } else {
            console.warn(`[Socket] ❌ Cannot emit "${event}": IO not initialized`);
        }
    }
}

export const socketService = SocketService.getInstance();
