import { Router } from "express";
import { register, login, loginAdmin, forgotPassword, verifyResetOtp, resetPassword } from "../controllers/authController";

export const authRouter = Router();

authRouter.post("/register", register);
authRouter.post("/login", login);
authRouter.post("/admin/login", loginAdmin);
authRouter.post("/forgot-password", forgotPassword);
authRouter.post("/verify-otp", verifyResetOtp);
authRouter.post("/reset-password", resetPassword);
