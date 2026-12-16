import express, { Application, Request, Response, NextFunction } from 'express';
import cors from 'cors';
import path from 'path';
import { authRouter } from './routes/auth';
import { serviceRouter } from './routes/serviceRoutes';
import orderRoutes from "./routes/orderRoutes";
import chatRoutes from "./routes/chatRoutes";
import reviewRoutes from "./routes/reviewRoutes";
import walletRoutes from "./routes/walletRoutes";
import userRoutes from "./routes/userRoutes";
import { adminRouter } from './routes/admin';
import aiRoutes from './routes/aiRoutes';

const app: Application = express();

// Konfigurasi CORS lengkap untuk Flutter Web & Mobile
app.use(
  cors({
    origin: '*',
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);

app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));

// Akses publik untuk folder foto sampul jasa
app.use('/uploads', express.static(path.join(process.cwd(), 'uploads')));

app.get('/', (req: Request, res: Response) => {
  res.json({ status: 'OK', message: 'API Jasa Mahasiswa aktif!' });
});

// Pendaftaran Route Admin
app.use('/api/admin', adminRouter);

// Pendaftaran Route Service
app.use('/api/services', serviceRouter);

// Rute dasar untuk mengecek status server
app.get('/', (req: Request, res: Response) => {
    res.send('Server API Jasa Mahasiswa Berjalan dengan Baik 🚀');
});

// Pendaftaran Route
app.use('/api/auth', authRouter);
app.use('/api/admin', adminRouter); // 2. Daftarkan rute admin di sini

// Pendaftaran Route Order
app.use("/api/orders", orderRoutes);

// Pendaftaran Route Chat
app.use("/api/chats", chatRoutes);

// Pendaftaran Route AI Assistant
app.use('/api/ai', aiRoutes);

// Pendaftaran Route Review
app.use("/api/reviews", reviewRoutes);

// Pendaftaran Route Wallet
app.use("/api/wallets", walletRoutes);

// Pendaftaran Route User
app.use("/api/users", userRoutes);

// Global Error Handler
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
    console.error("Global Error:", err);
    res.status(500).json({ message: "Internal server error" });
});

export default app;