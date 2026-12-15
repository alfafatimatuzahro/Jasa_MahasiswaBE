import { Router } from "express";
import {
    getConversations,
    getMessages,
    sendMessage,
    setUserOffline
} from "../controllers/chatController";

const router = Router();

router.get("/conversations/:userId", getConversations);
router.get("/messages/:userId/:counterpartId", getMessages);
router.post("/messages", sendMessage);
router.post("/offline/:userId", setUserOffline);

export default router;
