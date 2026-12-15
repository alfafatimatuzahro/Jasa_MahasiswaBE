import { Request, Response, NextFunction } from "express";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import pool from "../config/db";
import { UserModel } from "../models/userModel";

const signUserToken = (user: any) => {
    const secret = process.env.JWT_SECRET || "jasa_mahasiswa_secret_key_2026";
    return jwt.sign(
        { id: user.id, role: user.role },
        secret,
        { expiresIn: "7d" }
    );
};

// Registrasi akun baru Mahasiswa
export const register = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const nama = (req.body.nama || req.body.name || "").toString().trim();
        const email = (req.body.email || "").toString().trim().toLowerCase();
        const password = (req.body.password || "").toString();

        if (!nama || !email || !password) {
            return res.status(400).json({ message: "Nama, email, dan password wajib diisi" });
        }
        if (password.length < 8) {
            return res.status(400).json({ message: "Password minimal 8 karakter" });
        }

        const existingUser = await UserModel.findByEmail(email);
        if (existingUser) {
            return res.status(409).json({ message: "Email sudah terdaftar, silakan login" });
        }

        const hashedPassword = await bcrypt.hash(password, 10);
        const [result]: any = await pool.query(
            `INSERT INTO users (nama, email, password, role, status_verifikasi)
             VALUES (?, ?, ?, 'mahasiswa', 'pending')`,
            [nama, email, hashedPassword]
        );

        const newUserId = result.insertId;
        const newUser = {
            id: newUserId,
            nama,
            email,
            role: "mahasiswa",
            universitas: null,
            jurusan: null,
            foto_url: null
        };

        const token = signUserToken(newUser);

        return res.status(201).json({
            message: "Registrasi berhasil",
            token,
            user: newUser
        });
    } catch (error) {
        next(error);
    }
};

// Login umum (untuk aplikasi mobile Mahasiswa & Penyedia Jasa)
export const login = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { email, password } = req.body;

        const user = await UserModel.findByEmail(email);
        if (!user) {
            return res.status(401).json({ message: "Email atau password salah" });
        }

        const isValidPassword = await bcrypt.compare(password, user.password);
        if (!isValidPassword) {
            return res.status(401).json({ message: "Email atau password salah" });
        }

        const token = signUserToken(user);

        try {
            if (user?.id) {
                try { await pool.query("ALTER TABLE users ADD COLUMN last_active_at DATETIME NULL"); } catch (_) {}
                await pool.query("UPDATE users SET last_active_at = NOW() WHERE id = ?", [user.id]);
            }
        } catch (_) {}
        return res.status(200).json({
            message: "Login berhasil",
            token,
            user: {
                id: user.id,
                nama: user.nama,
                email: user.email,
                role: user.role,
                universitas: user.universitas,
                jurusan: user.jurusan,
                foto_url: user.foto_url
            }
        });
    } catch (error) {
        next(error);
    }
};

// Login khusus Dashboard Admin
export const loginAdmin = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { email, password } = req.body;

        const user = await UserModel.findByEmail(email);
        if (!user) {
            return res.status(401).json({ message: "Email atau password salah" });
        }

        const isValidPassword = await bcrypt.compare(password, user.password);
        if (!isValidPassword) {
            return res.status(401).json({ message: "Email atau password salah" });
        }

        if (user.role !== "admin") {
            return res.status(403).json({ message: "Akses ditolak! Hanya Admin yang diizinkan." });
        }

        const token = signUserToken(user);

        return res.status(200).json({
            message: "Login Admin berhasil",
            token,
            user: { id: user.id, nama: user.nama, email: user.email, role: user.role }
        });
    } catch (error) {
        next(error);
    }
};

// 1. Request Kode OTP Lupa Password
export const forgotPassword = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const email = (req.body.email || "").toString().trim().toLowerCase();
        if (!email) {
            return res.status(400).json({ message: "Email wajib diisi" });
        }

        const user = await UserModel.findByEmail(email);
        if (!user) {
            return res.status(404).json({ message: "Email tidak terdaftar di sistem" });
        }

        // Pastikan kolom OTP tersedia di tabel users
        try { await pool.query("ALTER TABLE users ADD COLUMN reset_otp VARCHAR(10) NULL"); } catch (_) {}
        try { await pool.query("ALTER TABLE users ADD COLUMN reset_otp_expires DATETIME NULL"); } catch (_) {}

        // Generate 6 digit OTP
        const otp = Math.floor(1000 + Math.random() * 9000).toString();
        const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // Berlaku 15 menit

        await pool.query(
            "UPDATE users SET reset_otp = ?, reset_otp_expires = ? WHERE id = ?",
            [otp, expiresAt, user.id]
        );

        console.log(`[OTP RESET PASSWORD] Email: ${email} | Kode OTP: ${otp}`);

        return res.status(200).json({
            message: "Kode OTP berhasil dibuat (berlaku 15 menit)",
            otp_dev: otp // Memudahkan pengujian lokal di Flutter
        });
    } catch (error) {
        next(error);
    }
};

// 2. Verifikasi OTP & Simpan Password Baru
export const resetPassword = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const email = (req.body.email || "").toString().trim().toLowerCase();
        const otp = (req.body.otp || "").toString().trim();
        const newPassword = (req.body.new_password || req.body.password || "").toString();

        if (!email || !otp || !newPassword) {
            return res.status(400).json({ message: "Email, kode OTP, dan password baru wajib diisi" });
        }
        if (newPassword.length < 8) {
            return res.status(400).json({ message: "Password baru minimal 8 karakter" });
        }

        const [rows]: any = await pool.query(
            "SELECT id, reset_otp, reset_otp_expires FROM users WHERE email = ? LIMIT 1",
            [email]
        );
        const user = rows[0];

        if (!user || !user.reset_otp || user.reset_otp !== otp) {
            return res.status(400).json({ message: "Kode OTP tidak valid" });
        }

        if (user.reset_otp_expires && new Date(user.reset_otp_expires) < new Date()) {
            return res.status(400).json({ message: "Kode OTP sudah kedaluwarsa, silakan minta ulang" });
        }

        const hashedPassword = await bcrypt.hash(newPassword, 10);
        await pool.query(
            "UPDATE users SET password = ?, reset_otp = NULL, reset_otp_expires = NULL WHERE id = ?",
            [hashedPassword, user.id]
        );

        return res.status(200).json({
            message: "Password berhasil diperbarui! Silakan login dengan password baru."
        });
    } catch (error) {
        next(error);
    }
};

// Verifikasi OTP sebelum masuk ke form password baru
export const verifyResetOtp = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const email = (req.body.email || "").toString().trim().toLowerCase();
        const otp = (req.body.otp || "").toString().trim();

        if (!email || !otp) {
            return res.status(400).json({ message: "Email dan kode OTP wajib diisi" });
        }

        const [rows]: any = await pool.query(
            "SELECT id, reset_otp, reset_otp_expires FROM users WHERE email = ? LIMIT 1",
            [email]
        );
        const user = rows[0];

        if (!user || !user.reset_otp || user.reset_otp !== otp) {
            return res.status(400).json({ message: "Kode OTP salah! Periksa kembali kode Anda." });
        }

        if (user.reset_otp_expires && new Date(user.reset_otp_expires) < new Date()) {
            return res.status(400).json({ message: "Kode OTP sudah kedaluwarsa, silakan kirim ulang." });
        }

        return res.status(200).json({ message: "Kode OTP valid" });
    } catch (error) {
        next(error);
    }
};